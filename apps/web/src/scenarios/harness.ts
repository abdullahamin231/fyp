/**
 * Shared set-up for the end-to-end scenarios: a real local Supabase (Postgres,
 * PostgREST, Auth) behind the real webhook route, poller and reconciler. Only
 * the vendors are stood in for, by intercepting `fetch`.
 */
import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { vi } from "vitest";
import { jiraIssueWebhook, type IssueOverrides } from "@/lib/integrations/jira-webhook.fixture";

const url = process.env.SCENARIO_SUPABASE_URL ?? "";
const key = process.env.SCENARIO_SERVICE_KEY ?? "";
// These scenarios write freely. They must never be pointed at a hosted project.
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url) || !key) {
  throw new Error("Set SCENARIO_SUPABASE_URL to a local Supabase and SCENARIO_SERVICE_KEY to its service key");
}
process.env.NEXT_PUBLIC_SUPABASE_URL = url;
process.env.SUPABASE_SECRET_KEY = key;

const { POST } = await import("@/app/api/webhooks/[provider]/[workspaceId]/route");

export const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

const SECRET = "scenario-secret";
export const REPO = "acme/shop";
export const HOUR = 3_600_000;
export const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

/** What the stand-in vendors answer. Scenarios change it as the outside world changes. */
export const vendor = {
  jiraDown: false,
  githubPulls: [] as Record<string, unknown>[],
  /** Files each pull request changes, by number (Rule 3). */
  githubFiles: new Map<number, string[]>(),
  /** Commits of each pull request, oldest first, by number. */
  githubCommits: new Map<number, { sha: string; message: string; date: string }[]>(),
  jiraIssues: [] as Record<string, unknown>[],
  figmaVersions: [] as { id: string; created_at: string }[],
  figmaText: new Map<string, string>(),
};

const realFetch = globalThis.fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function standInVendors() {
  vendor.jiraDown = false;
  vendor.githubPulls = [];
  vendor.githubFiles = new Map();
  vendor.githubCommits = new Map();
  vendor.jiraIssues = [];
  vendor.figmaVersions = [];
  vendor.figmaText = new Map();
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const target = new URL(input instanceof Request ? input.url : String(input));
    if (target.origin === new URL(url).origin) return realFetch(input, init);
    if (target.host === "api.github.com") {
      const commits = /\/pulls\/(\d+)\/commits$/.exec(target.pathname);
      if (commits) return json((vendor.githubCommits.get(Number(commits[1])) ?? []).map((c) => ({ sha: c.sha, commit: { message: c.message, committer: { date: c.date } } })));
      const files = /\/pulls\/(\d+)\/files$/.exec(target.pathname);
      if (files) return json((vendor.githubFiles.get(Number(files[1])) ?? []).map((filename) => ({ filename })));
      if (!target.pathname.endsWith("/pulls")) return json([]);
      return json(vendor.githubPulls.filter((pr) => pr.state === target.searchParams.get("state")));
    }
    if (target.host === "api.atlassian.com") {
      return vendor.jiraDown ? json({ message: "unavailable" }, 503) : json({ issues: vendor.jiraIssues, isLast: true });
    }
    if (target.host === "api.figma.com") {
      if (target.pathname.endsWith("/versions")) return json({ versions: vendor.figmaVersions });
      const version = target.searchParams.get("version") ?? "";
      return json({
        name: "Checkout",
        version,
        document: { children: [{ name: "Cart", children: [{ id: "12:34", name: "Discount code", type: "FRAME",
          children: [{ type: "TEXT", name: "Label", characters: vendor.figmaText.get(version) ?? "" }] }] }] },
      });
    }
    throw new Error(`scenario: unexpected outbound request to ${target.host}`);
  });
}

async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

export const MEMBER_ACCOUNT = "5b10a2844c20165700ede21g"; // the fixture's Jira assignee

/** A fresh workspace with one member and all three providers connected. */
export async function workspace(options: { memberAccount?: string } = {}) {
  const tag = randomUUID().slice(0, 8);
  const created = await db.auth.admin.createUser({ email: `member-${tag}@example.com`, password: randomUUID(), email_confirm: true });
  if (created.error) throw new Error(created.error.message);
  const userId = created.data.user.id;
  const ws = await must(db.from("workspaces").insert({ name: `Scenario ${tag}`, slug: `scenario-${tag}`, created_by: userId }).select("id").single());
  const id = (ws as { id: string }).id;
  await must(db.from("workspace_members").upsert({ workspace_id: id, user_id: userId, role: "owner" }, { onConflict: "workspace_id,user_id" }).select());
  await must(db.from("integration_connections").insert((["github", "jira", "figma"] as const).map((provider) => ({
    workspace_id: id,
    provider,
    access_token_ciphertext: "scenario-token",
    webhook_secret_ciphertext: SECRET,
    external_account_id: provider === "jira" ? "cloud-1" : `${provider}-account`,
    connected_account_id: provider === "jira" ? (options.memberAccount ?? MEMBER_ACCOUNT) : null,
    scopes: ["read"], // an empty list means "webhook secret only", never used to call out
    created_by: userId,
  }))).select());
  return { id, userId };
}

async function post(provider: "github" | "jira", workspaceId: string, payload: unknown, headers: Record<string, string>) {
  const body = JSON.stringify(payload);
  const signature = `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
  const request = new Request(`http://localhost/api/webhooks/${provider}/${workspaceId}`, {
    method: "POST",
    body,
    headers: { ...headers, [provider === "github" ? "x-hub-signature-256" : "x-hub-signature"]: signature },
  });
  const response = await POST(request as never, { params: Promise.resolve({ provider, workspaceId }) });
  const result = (await response.json()) as Record<string, unknown>;
  if (response.status !== 200) throw new Error(`${provider} webhook ${response.status}: ${JSON.stringify(result)}`);
  return result;
}

export interface Delivery {
  name: string;
  send: (workspaceId: string) => Promise<unknown>;
}

export function jira(name: string, issue: IssueOverrides): Delivery {
  const payload = jiraIssueWebhook(issue);
  return { name, send: (ws) => post("jira", ws, payload, { "x-atlassian-webhook-identifier": name }) };
}

export function pullRequest(name: string, options: { action: string; merged?: boolean; at: string; title?: string; number?: number }): Delivery {
  const merged = options.merged ?? false;
  const number = options.number ?? 7;
  const payload = {
    action: options.action,
    number,
    repository: { full_name: REPO },
    sender: { id: 99, login: "dev" },
    pull_request: {
      number,
      title: options.title ?? "UNI-42 apply discount codes",
      state: options.action === "closed" ? "closed" : "open",
      merged,
      merged_at: merged ? options.at : null,
      updated_at: options.at,
      user: { id: 99, login: "dev" },
      base: { sha: "a".repeat(40) },
      head: { sha: "b".repeat(40), ref: "feat/discounts" },
    },
  };
  return { name, send: (ws) => post("github", ws, payload, { "x-github-event": "pull_request", "x-github-delivery": name }) };
}

export async function rows<T = Record<string, unknown>>(table: string, workspaceId: string, columns = "*"): Promise<T[]> {
  return (await must(db.from(table).select(columns).eq("workspace_id", workspaceId))) as T[];
}

export async function findings(workspaceId: string) {
  const ids = (await rows<{ id: string }>("nodes", workspaceId, "id")).map((n) => n.id);
  if (ids.length === 0) return [];
  return (await must(db.from("findings").select("id, rule_id, kind, state, annotation, subject_node_id").in("subject_node_id", ids))) as {
    id: string; rule_id: string | null; kind: string; state: string; annotation: string; subject_node_id: string;
  }[];
}

/** The state a reviewer would see, with ids and timestamps of this run removed. */
export async function finalState(workspaceId: string) {
  const nodes = await rows<{ id: string; type: string; external_id: string; status: string | null; version: string | null; valid_to: string | null }>("nodes", workspaceId);
  const names = new Map(nodes.map((n) => [n.id, `${n.type}:${n.external_id}`]));
  const edges = (await must(db.from("edges").select("from_id, to_id, type, link_state").in("from_id", nodes.map((n) => n.id)))) as {
    from_id: string; to_id: string; type: string; link_state: string;
  }[];
  return {
    artefacts: nodes.filter((n) => n.type !== "Person" && n.valid_to === null).map((n) => `${n.type} ${n.external_id} status=${n.status}`).sort(),
    tracks: edges.filter((e) => e.type === "TRACKS" && e.link_state === "active").map((e) => `${names.get(e.from_id)} -> ${names.get(e.to_id)}`).sort(),
    findings: (await findings(workspaceId)).map((f) => `${f.rule_id} ${f.state} ${names.get(f.subject_node_id)}`).sort(),
  };
}
