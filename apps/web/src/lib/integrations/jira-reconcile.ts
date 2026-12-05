import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { admin } from "@/lib/supabase/admin";
import { jiraAdapter } from "./adapters";
import { projectKeyOf, recordCheckpoint, tryClearSourceStale, tryMarkSourceStale } from "./checkpoints";
import { asRecord, text } from "./common";
import { loadJiraCriteriaField } from "./pipeline-settings";
import { evaluateWorkflowRule, ingestJiraIssue, upsertNormalizedEvents, type TicketResult } from "./pipeline";
import { persistDelivery } from "./server";
import { getProviderToken } from "./tokens";

/**
 * Jira webhooks are best effort. Reconciliation asks Jira which issues changed
 * recently (enhanced JQL search) and replays, through the webhook path, every
 * issue whose `updated` time the graph has not recorded. The delivery id is
 * `reconcile:<key>@<updated>`, so a repeat run, or the real webhook arriving
 * late, changes nothing. A project whose replay fails is marked stale and the
 * pass moves on to the next project.
 * https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/
 */

export interface JiraReconcileResult {
  seen: number;
  replayed: { key: string; updated: string; result: TicketResult | null }[];
  /** Projects whose replay stopped at a failure. */
  errors: { projectKey: string; error: string }[];
}

const MAX_PAGES = 10;
const DEFAULT_WINDOW_MINUTES = 24 * 60;
/** Marks a staleness that the next successful search is enough to clear. */
const SEARCH_FAILED = "Jira search failed: ";

/** Every Jira project this workspace has ingested from. */
async function knownProjects(db: SupabaseClient, workspaceId: string): Promise<string[]> {
  const checkpoints = await db.from("checkpoints").select("resource_id").eq("workspace_id", workspaceId).eq("source_tool", "jira");
  if (checkpoints.error) throw new Error(`checkpoints: ${checkpoints.error.message}`);
  const tickets = await db.from("nodes").select("external_id").eq("workspace_id", workspaceId).in("type", ["Ticket", "Requirement"]).is("valid_to", null);
  if (tickets.error) throw new Error(`nodes: ${tickets.error.message}`);
  return [...new Set([
    ...((checkpoints.data ?? []) as { resource_id: string }[]).map((row) => row.resource_id),
    ...((tickets.data ?? []) as { external_id: string }[]).map((row) => projectKeyOf(row.external_id)),
  ])];
}

/**
 * A search that fails names no project, and says nothing about any of them: all
 * are stale until a search succeeds (FR-16).
 */
async function markSearchFailed(db: SupabaseClient, workspaceId: string, error: unknown): Promise<void> {
  const reason = `${SEARCH_FAILED}${error instanceof Error ? error.message : String(error)}`;
  try {
    for (const projectKey of await knownProjects(db, workspaceId)) {
      await tryMarkSourceStale(db, { workspaceId, provider: "jira", resource: { provider: "jira", projectKey }, reason });
    }
  } catch (cause) {
    // The search's own error is the one the caller must see.
    console.error(JSON.stringify({ message: "could not mark Jira projects stale", workspaceId, error: cause instanceof Error ? cause.message : String(cause) }));
  }
}

/** The search succeeded: projects it returned nothing for are current again. */
async function clearSearchFailures(db: SupabaseClient, workspaceId: string, handled: Set<string>): Promise<void> {
  const stale = await db.from("checkpoints").select("resource_id, stale_reason")
    .eq("workspace_id", workspaceId).eq("source_tool", "jira").eq("source_stale", true);
  if (stale.error) throw new Error(`checkpoints: ${stale.error.message}`);
  for (const row of (stale.data ?? []) as { resource_id: string; stale_reason: string | null }[]) {
    if (handled.has(row.resource_id) || !row.stale_reason?.startsWith(SEARCH_FAILED)) continue;
    await tryClearSourceStale(db, { workspaceId, provider: "jira", resource: { provider: "jira", projectKey: row.resource_id } });
  }
}

/**
 * The search returns each issue as it is now. Edits made and then overwritten
 * since the stored version are only in its changelog: record each as an event,
 * without applying it to the graph, which the current state supersedes.
 */
async function recordMissedChanges(
  db: SupabaseClient,
  workspaceId: string,
  issue: Record<string, unknown>,
  range: { after: number; before: number; receivedAt: Date },
): Promise<number> {
  const key = text(issue.key)!;
  const histories = asRecord(issue.changelog).histories;
  let recorded = 0;
  for (const history of (Array.isArray(histories) ? histories : []).map(asRecord)) {
    const created = text(history.created);
    const id = text(history.id);
    const at = created ? Date.parse(created) : Number.NaN;
    // The change at `before` is the current state, which the replay itself records.
    if (!id || !(at > range.after && at < range.before)) continue;
    const payload = {
      webhookEvent: "jira:issue_updated",
      timestamp: at,
      issue: { key, fields: { updated: created } },
      changelog: { id, items: history.items },
      user: { accountId: text(asRecord(history.author).accountId) },
    };
    const deliveryId = `reconcile-history:${key}:${id}`;
    const events = await upsertNormalizedEvents(db, workspaceId, "jira",
      jiraAdapter.normalise(payload, range.receivedAt, new Headers({ "x-atlassian-webhook-identifier": deliveryId })),
      createHash("sha256").update(JSON.stringify(payload)).digest("hex"));
    if (!events[0]) continue;
    await persistDelivery({ workspaceId, provider: "jira", deliveryId, eventId: events[0].eventId, payload });
    recorded++;
  }
  return recorded;
}

/** Issues updated in the window, with the fields ingestion reads. */
export async function searchUpdatedIssues(
  token: string,
  cloudId: string,
  input: { windowMinutes: number; extraFields: string[] },
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>[]> {
  const fields = ["summary", "description", "labels", "status", "assignee", "reporter", "updated", ...input.extraFields].join(",");
  const jql = `updated >= -${input.windowMinutes}m ORDER BY updated ASC`;
  const issues: Record<string, unknown>[] = [];
  const tokens = new Set<string>();
  let next: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    // The changelog is how edits made between two passes are put on record.
    const params = new URLSearchParams({ jql, fields, expand: "changelog", maxResults: "100" });
    if (next) params.set("nextPageToken", next);
    const response = await fetchImpl(`https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/search/jql?${params}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Jira search returned ${response.status}`);
    const body = (await response.json()) as { issues?: Record<string, unknown>[]; nextPageToken?: string; isLast?: boolean };
    issues.push(...(body.issues ?? []));
    // Guard against a token chain that never ends.
    if (body.isLast !== false || !body.nextPageToken || tokens.has(body.nextPageToken)) break;
    tokens.add(body.nextPageToken);
    next = body.nextPageToken;
  }
  return issues;
}

export async function reconcileJiraWorkspace(
  workspaceId: string,
  deps: { search?: (extraFields: string[]) => Promise<Record<string, unknown>[]>; windowMinutes?: number; now?: () => Date } = {},
): Promise<JiraReconcileResult> {
  const db = admin();
  const windowMinutes = deps.windowMinutes ?? DEFAULT_WINDOW_MINUTES;
  const criteriaField = await loadJiraCriteriaField(workspaceId, db);
  const extraFields = criteriaField ? [criteriaField] : [];
  const search =
    deps.search ??
    (async (fields: string[]) => {
      const { accessToken, account } = await getProviderToken(workspaceId, "jira");
      if (!account.id) throw new Error("The Jira connection has no site (cloudId); reconnect Jira");
      return searchUpdatedIssues(accessToken, account.id, { windowMinutes, extraFields: fields });
    });
  let issues: Record<string, unknown>[];
  try {
    issues = await search(extraFields);
  } catch (error) {
    await markSearchFailed(db, workspaceId, error);
    throw error;
  }

  const keys = issues.map((issue) => text(issue.key)).filter((key): key is string => Boolean(key));
  const known = await db
    .from("nodes")
    .select("external_id, version")
    .eq("workspace_id", workspaceId)
    .in("type", ["Ticket", "Requirement"])
    .is("valid_to", null)
    .in("external_id", keys);
  if (known.error) throw new Error(`nodes: ${known.error.message}`);
  const seenVersion = new Map(((known.data ?? []) as { external_id: string; version: string | null }[]).map((n) => [n.external_id, n.version]));

  // Grouped by project, keeping the search's oldest-first order inside each.
  const projects = new Map<string, Record<string, unknown>[]>();
  for (const issue of issues) {
    const key = text(issue.key);
    if (!key) continue;
    const projectKey = projectKeyOf(key);
    projects.set(projectKey, [...(projects.get(projectKey) ?? []), issue]);
  }

  const replayed: JiraReconcileResult["replayed"] = [];
  const errors: JiraReconcileResult["errors"] = [];
  for (const [projectKey, projectIssues] of projects) {
    const source = { workspaceId, provider: "jira" as const, resource: { provider: "jira" as const, projectKey } };
    try {
      // A failure stops this project here: a later issue's checkpoint would clear the flag.
      for (const issue of projectIssues) {
        const key = text(issue.key)!;
        const updated = text(asRecord(issue.fields).updated);
        if (!updated || seenVersion.get(key) === updated) continue;
        const receivedAt = deps.now?.() ?? new Date();
        const stored = seenVersion.get(key);
        await recordMissedChanges(db, workspaceId, issue, {
          // A ticket the graph has never held has no stored version: go back as far as the search did.
          after: stored ? Date.parse(stored) : receivedAt.getTime() - windowMinutes * 60_000,
          before: Date.parse(updated),
          receivedAt,
        });
        const payload = { webhookEvent: "jira:issue_updated", timestamp: Date.parse(updated) || receivedAt.getTime(), issue, user: { displayName: "unify-reconcile" } };
        const deliveryId = `reconcile:${key}@${updated}`;
        const events = await upsertNormalizedEvents(db, workspaceId, "jira",
          jiraAdapter.normalise(payload, receivedAt, new Headers({ "x-atlassian-webhook-identifier": deliveryId })),
          createHash("sha256").update(JSON.stringify(payload)).digest("hex"));
        const event = events[0];
        if (!event) continue;
        await persistDelivery({ workspaceId, provider: "jira", deliveryId, eventId: event.eventId, payload });
        const result = await ingestJiraIssue(db, workspaceId, event.eventId, payload, criteriaField, event.occurredAt);
        if (result?.kind === "ticket") await evaluateWorkflowRule(db, result.nodeId);
        // Last, as in the webhook route: a checkpoint promises the event was applied.
        await recordCheckpoint(db, { ...source, eventId: event.eventId, eventTime: event.occurredAt });
        replayed.push({ key, updated, result });
      }
      await tryClearSourceStale(db, source);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await tryMarkSourceStale(db, { ...source, reason: message });
      errors.push({ projectKey, error: message });
    }
  }
  await clearSearchFailures(db, workspaceId, new Set(projects.keys()));
  return { seen: issues.length, replayed, errors };
}

/** Workspaces with a Jira connection, for the scheduled pass. */
export async function jiraConnectedWorkspaces(): Promise<{ id: string; slug: string }[]> {
  const { data, error } = await admin().from("integration_connections").select("workspace_id, workspaces(slug)").eq("provider", "jira");
  if (error) throw new Error(`integration_connections: ${error.message}`);
  return ((data ?? []) as unknown as { workspace_id: string; workspaces: { slug: string } | null }[]).map((row) => ({
    id: row.workspace_id,
    slug: row.workspaces?.slug ?? row.workspace_id,
  }));
}
