import { createHash } from "node:crypto";
import { admin } from "@/lib/supabase/admin";
import { tryClearSourceStale, tryMarkSourceStale } from "./checkpoints";
import { asRecord, text } from "./common";
import { githubDeliveryEventId } from "./events";
import { openPullRequests, pullRequestCommits, recentlyClosedPullRequests, type GithubCommit } from "./github";
import { processPullRequestDelivery, type PullRequestOutcome } from "./pipeline";
import { persistDelivery } from "./server";
import { getProviderToken } from "./tokens";

/**
 * GitHub delivers webhooks best-effort. Reconciliation lists each analysed
 * repository's open pull requests, and those closed or merged recently, and
 * replays through the exact webhook path any whose head or state the graph has
 * not seen. Delivery ids are deterministic, so running it twice, or a late real
 * webhook for the same change, changes nothing.
 */

/** How far back a lost merge or close is still looked for. */
const CLOSED_WINDOW_DAYS = 7;

export interface ReconcileResult {
  repo: string;
  open: number;
  replayed: { number: number; head: string; outcome: PullRequestOutcome }[];
  error?: string;
}

export async function reconcileGithubWorkspace(
  workspaceId: string,
  deps: {
    openPullRequests?: (repo: string) => Promise<Record<string, unknown>[]>;
    closedPullRequests?: (repo: string, since: Date) => Promise<Record<string, unknown>[]>;
    commits?: (repo: string, number: number) => Promise<GithubCommit[]>;
    now?: () => Date;
  } = {},
): Promise<ReconcileResult[]> {
  const db = admin();
  const targets = await db.from("analysis_targets").select("repo_full_name").eq("workspace_id", workspaceId);
  if (targets.error) throw new Error(`analysis_targets: ${targets.error.message}`);
  const list =
    deps.openPullRequests ??
    (async (repo: string) => openPullRequests((await getProviderToken(workspaceId, "github")).accessToken, repo));

  const listClosed =
    deps.closedPullRequests ??
    (async (repo: string, since: Date) => recentlyClosedPullRequests((await getProviderToken(workspaceId, "github")).accessToken, repo, since));

  const listCommits =
    deps.commits ??
    (async (repo: string, number: number) => pullRequestCommits((await getProviderToken(workspaceId, "github")).accessToken, repo, number));

  const results: ReconcileResult[] = [];
  for (const { repo_full_name: repo } of (targets.data ?? []) as { repo_full_name: string }[]) {
    const source = { workspaceId, provider: "github" as const, resource: { provider: "github" as const, repositoryFullName: repo } };
    try {
      const open = await list(repo);
      const since = new Date((deps.now?.() ?? new Date()).getTime() - CLOSED_WINDOW_DAYS * 86_400_000);
      const prs = [...open, ...(await listClosed(repo, since))];
      const nodes = await db
        .from("nodes")
        .select("external_id, version, status")
        .eq("workspace_id", workspaceId)
        .eq("type", "PullRequest")
        .in("external_id", prs.map((pr) => `${repo}#${pr.number}`));
      if (nodes.error) throw new Error(`nodes: ${nodes.error.message}`);
      const seen = new Map(((nodes.data ?? []) as { external_id: string; version: string | null; status: string | null }[]).map((n) => [n.external_id, n]));

      const replayed: ReconcileResult["replayed"] = [];
      for (const pr of prs) {
        const number = Number(pr.number);
        const head = text(asRecord(pr.head).sha);
        if (!head) continue;
        const known = seen.get(`${repo}#${number}`);
        const state = pr.merged === true ? "merged" : pr.state === "closed" ? "closed" : "open";
        const knownState = known?.status ?? "open";
        if (known && known.version === head && knownState === state) continue;
        const action = state !== "open" ? "closed" : knownState !== "open" ? "reopened" : "synchronize";
        // NFR-02: pushes made between two passes are only visible as commits. Replay each head the
        // graph never saw, oldest first, so every one is on record before the latest.
        if (known?.version && known.version !== head) {
          for (const sha of await intermediateHeads(listCommits, repo, number, known.version, head)) {
            const replay = { action: "synchronize", number, pull_request: { ...pr, state: "open", merged: false, merged_at: null, head: { ...asRecord(pr.head), sha: sha.sha }, updated_at: sha.date ?? pr.updated_at }, repository: { full_name: repo }, sender: { login: "unify-reconcile" } };
            const id = `reconcile:${repo}#${number}@${sha.sha}`;
            await persistDelivery({ workspaceId, provider: "github", deliveryId: id, eventId: await githubDeliveryEventId(db, workspaceId, id), payload: replay });
            await processPullRequestDelivery(db, { workspaceId, deliveryId: id, payload: replay, rawHash: createHash("sha256").update(JSON.stringify(replay)).digest("hex"), receivedAt: deps.now?.() ?? new Date() });
          }
        }
        const payload = { action, number, pull_request: pr, repository: { full_name: repo }, sender: { login: "unify-reconcile" } };
        // A head is named once. A change of state also carries its time, so that
        // closing the same head a second time is not mistaken for a redelivery.
        const deliveryId = `reconcile:${repo}#${number}@${head}${action === "synchronize" ? "" : `:${state}@${String(pr.updated_at)}`}`;
        const body = JSON.stringify(payload);
        await persistDelivery({ workspaceId, provider: "github", deliveryId, eventId: await githubDeliveryEventId(db, workspaceId, deliveryId), payload });
        const outcome = await processPullRequestDelivery(db, {
          workspaceId,
          deliveryId,
          payload,
          rawHash: createHash("sha256").update(body).digest("hex"),
          receivedAt: deps.now?.() ?? new Date(),
        });
        replayed.push({ number, head, outcome });
      }
      await tryClearSourceStale(db, source);
      results.push({ repo, open: open.length, replayed });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await tryMarkSourceStale(db, { ...source, reason: message });
      results.push({ repo, open: 0, replayed: [], error: message });
    }
  }
  return results;
}

/** Most intermediate heads replayed for one pull request in one pass. */
const MAX_INTERMEDIATE = 20;

/**
 * The commits pushed after `known` and before `head`, oldest first. Empty when the
 * commit list is unavailable or does not contain `known` (a force-push rewrote it):
 * the latest head is still replayed by the caller.
 */
async function intermediateHeads(
  list: (repo: string, number: number) => Promise<GithubCommit[]>,
  repo: string,
  number: number,
  known: string,
  head: string,
): Promise<GithubCommit[]> {
  try {
    const commits = await list(repo, number);
    const from = commits.findIndex((c) => c.sha === known);
    if (from < 0) return [];
    return commits.slice(from + 1).filter((c) => c.sha !== head).slice(-MAX_INTERMEDIATE);
  } catch {
    return [];
  }
}

/** Workspaces with a GitHub connection, for the scheduled pass. */
export async function githubConnectedWorkspaces(): Promise<{ id: string; slug: string }[]> {
  const { data, error } = await admin().from("integration_connections").select("workspace_id, workspaces(slug)").eq("provider", "github");
  if (error) throw new Error(`integration_connections: ${error.message}`);
  return ((data ?? []) as unknown as { workspace_id: string; workspaces: { slug: string } | null }[]).map((row) => ({
    id: row.workspace_id,
    slug: row.workspaces?.slug ?? row.workspace_id,
  }));
}
