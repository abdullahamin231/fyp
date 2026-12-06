/**
 * Rule 3: overlapping change scope (FR-12).
 *
 * Two open pull requests that change the same files, with no ticket in common,
 * are likely to conflict or duplicate work. A pull request's scope is the set of
 * files it changes, held in the graph as `PullRequest -TOUCHES_COMPONENT-> file`
 * edges; each file is a `CodeSymbol` node whose payload says `kind: "file"`.
 *
 * Overlap is |A ∩ B| / min(|A|, |B|) over non-generated, non-vendor files, so a
 * small change wholly inside a large one counts as fully overlapping. The rule
 * record's threshold (0.5) is read from the database, not hard-coded.
 *
 * There are two ways to find the pairs, and they must agree (NFR-03, T11):
 *   - incremental: from one pull request whose scope just changed;
 *   - full rescan: from every open pull request in the workspace.
 * Both only *find* pairs; `raiseOverlapFindings` writes them, keyed on the pair,
 * so either path can run any number of times without a second finding.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectInChunks } from "@/lib/data/chunk";
import { routeAndDeliver } from "@/lib/data/route-finding";
import { insertEdge } from "./figma-sync";

const FILE_RESOLVER = "github:pr-files";
const DEFAULT_THRESHOLD = 0.5;
/** Pull request states in which a change is still active (the rule's guard). */
const ACTIVE = ["open", "in_review"];

export type FileClass = "source" | "generated" | "vendor";

const VENDOR = /(^|\/)(node_modules|vendor|third_party|\.yarn|bower_components)\//;
const GENERATED = /(^|\/)(dist|build|\.next|__generated__|generated|coverage)\/|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock)$|\.min\.(js|css)$|\.(generated|g)\.[a-z]+$|\.snap$/;

export function classifyFile(path: string): FileClass {
  if (VENDOR.test(path)) return "vendor";
  if (GENERATED.test(path)) return "generated";
  return "source";
}

/** Overlap of two scopes: shared files over the smaller scope; 0 when either is empty. */
export function overlapRatio(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const file of a) if (b.has(file)) shared++;
  return shared / Math.min(a.size, b.size);
}

export interface OverlapPair {
  /** The two pull-request node ids, lower id first, so a pair has one identity. */
  a: string;
  b: string;
  ratio: number;
  shared: string[];
}

type PrNode = { id: string; external_id: string; status: string | null };

/**
 * Bring a pull request's file edges in line with `files`: add the new, revoke the
 * ones no longer changed. Returns true when the scope changed.
 */
export async function recordPullRequestFiles(
  db: SupabaseClient,
  workspaceId: string,
  prNodeId: string,
  repo: string,
  files: string[],
): Promise<boolean> {
  const wanted = new Set(files.filter((path) => classifyFile(path) === "source"));
  const existing = await db.from("edges").select("id, to_id, node:nodes!edges_to_id_fkey!inner(external_id)")
    .eq("from_id", prNodeId).eq("type", "TOUCHES_COMPONENT").eq("link_state", "active").eq("resolver", FILE_RESOLVER);
  if (existing.error) throw new Error(`edges (rule 3, files): ${existing.error.message}`);
  const have = new Map(((existing.data ?? []) as unknown as { id: string; node: { external_id: string } }[]).map((row) => [row.node.external_id, row.id]));
  const want = new Map([...wanted].map((path) => [`${repo}:${path}`, path]));

  let changed = false;
  const gone = [...have].filter(([externalId]) => !want.has(externalId)).map(([, edgeId]) => edgeId);
  if (gone.length > 0) {
    const revoked = await db.from("edges").update({ link_state: "revoked", valid_to: new Date().toISOString() }).in("id", gone);
    if (revoked.error) throw new Error(`edges (rule 3, revoke): ${revoked.error.message}`);
    changed = true;
  }
  for (const [externalId, path] of want) {
    if (have.has(externalId)) continue;
    const node = await db.from("nodes").upsert(
      { workspace_id: workspaceId, type: "CodeSymbol", external_id: externalId, payload: { kind: "file", repo, path } },
      { onConflict: "workspace_id,type,external_id" },
    ).select("id").single();
    if (node.error) throw new Error(`nodes (rule 3, file): ${node.error.message}`);
    const made = await insertEdge(db, {
      from_id: prNodeId,
      to_id: (node.data as { id: string }).id,
      type: "TOUCHES_COMPONENT",
      source_class: "observed",
      confidence: 1,
      resolver: FILE_RESOLVER,
    });
    // A revoked edge frees its slot (unique index excludes revoked), so a returning file is re-added.
    if (made) changed = true;
  }
  return changed;
}

/** Active file edges for these pull requests: pull request id -> set of file node ids and names. */
async function scopes(db: SupabaseClient, prIds: string[]): Promise<Map<string, Map<string, string>>> {
  const rows = await selectInChunks<{ from_id: string; to_id: string; node: { external_id: string } }>("edges (rule 3, scopes)", prIds, (chunk) =>
    db.from("edges").select("from_id, to_id, node:nodes!edges_to_id_fkey!inner(external_id)")
      .eq("type", "TOUCHES_COMPONENT").eq("link_state", "active").eq("resolver", FILE_RESOLVER).in("from_id", chunk));
  const out = new Map<string, Map<string, string>>();
  for (const row of rows) {
    const set = out.get(row.from_id) ?? new Map<string, string>();
    set.set(row.to_id, row.node.external_id);
    out.set(row.from_id, set);
  }
  return out;
}

/** Pull-request ids -> the tickets each tracks. Two changes on one ticket are meant to overlap. */
async function trackedTickets(db: SupabaseClient, prIds: string[]): Promise<Map<string, Set<string>>> {
  const rows = await selectInChunks<{ from_id: string; to_id: string }>("edges (rule 3, tickets)", prIds, (chunk) =>
    db.from("edges").select("from_id, to_id").eq("type", "TRACKS").eq("link_state", "active").in("from_id", chunk));
  const out = new Map<string, Set<string>>();
  for (const row of rows) out.set(row.from_id, (out.get(row.from_id) ?? new Set()).add(row.to_id));
  return out;
}

function judge(prs: PrNode[], scope: Map<string, Map<string, string>>, tickets: Map<string, Set<string>>, threshold: number, only?: string): OverlapPair[] {
  const out: OverlapPair[] = [];
  for (let i = 0; i < prs.length; i++) {
    for (let j = i + 1; j < prs.length; j++) {
      const [x, y] = [prs[i]!, prs[j]!];
      if (only && x.id !== only && y.id !== only) continue;
      const sx = scope.get(x.id) ?? new Map<string, string>();
      const sy = scope.get(y.id) ?? new Map<string, string>();
      const ratio = overlapRatio(new Set(sx.keys()), new Set(sy.keys()));
      if (ratio < threshold) continue;
      const tx = tickets.get(x.id) ?? new Set<string>();
      if ([...(tickets.get(y.id) ?? [])].some((t) => tx.has(t))) continue; // a shared ticket
      const [a, b] = x.id < y.id ? [x.id, y.id] : [y.id, x.id];
      out.push({ a, b, ratio, shared: [...sx].filter(([id]) => sy.has(id)).map(([, name]) => name).sort() });
    }
  }
  return out.sort((p, q) => (p.a + p.b < q.a + q.b ? -1 : 1));
}

async function threshold(db: SupabaseClient) {
  const rule = await db.from("rules").select("id, version, severity, active, notify, guards").eq("id", "RULE_3").order("version", { ascending: false }).limit(1).maybeSingle();
  if (rule.error) throw new Error(`rules: ${rule.error.message}`);
  if (!rule.data?.active) return null;
  const guards = (rule.data.guards ?? []) as { path: string; op: string; value: unknown }[];
  const guard = guards.find((g) => g.path === "delta.scope.overlapRatio");
  return { rule: rule.data as { id: string; version: number; severity: string; notify: unknown }, value: typeof guard?.value === "number" ? guard.value : DEFAULT_THRESHOLD };
}

async function activePulls(db: SupabaseClient, workspaceId: string): Promise<PrNode[]> {
  const rows = await db.from("nodes").select("id, external_id, status").eq("workspace_id", workspaceId).eq("type", "PullRequest").is("valid_to", null);
  if (rows.error) throw new Error(`nodes (rule 3, pull requests): ${rows.error.message}`);
  return ((rows.data ?? []) as PrNode[]).filter((pr) => ACTIVE.includes((pr.status ?? "open").toLowerCase()))
    .sort((p, q) => (p.id < q.id ? -1 : 1));
}

/** Incremental: the overlapping pairs that involve one pull request. */
export async function overlapPairsFor(db: SupabaseClient, workspaceId: string, prNodeId: string): Promise<OverlapPair[]> {
  const rule = await threshold(db);
  if (!rule) return [];
  const prs = await activePulls(db, workspaceId);
  if (!prs.some((pr) => pr.id === prNodeId)) return [];
  // Only pull requests that share a file with this one can overlap with it.
  const mine = (await scopes(db, [prNodeId])).get(prNodeId);
  if (!mine || mine.size === 0) return [];
  const sharing = await selectInChunks<{ from_id: string }>("edges (rule 3, sharing)", [...mine.keys()], (chunk) =>
    db.from("edges").select("from_id").eq("type", "TOUCHES_COMPONENT").eq("link_state", "active").eq("resolver", FILE_RESOLVER).in("to_id", chunk));
  const near = new Set(sharing.map((row) => row.from_id));
  const candidates = prs.filter((pr) => near.has(pr.id) || pr.id === prNodeId);
  const ids = candidates.map((pr) => pr.id);
  return judge(candidates, await scopes(db, ids), await trackedTickets(db, ids), rule.value, prNodeId);
}

/** Full rescan: every overlapping pair among the workspace's active pull requests, from scratch. */
export async function overlapPairsAll(db: SupabaseClient, workspaceId: string): Promise<OverlapPair[]> {
  const rule = await threshold(db);
  if (!rule) return [];
  const prs = await activePulls(db, workspaceId);
  const ids = prs.map((pr) => pr.id);
  return judge(prs, await scopes(db, ids), await trackedTickets(db, ids), rule.value);
}

/** Write one routed finding per pair; replays and the other path find the same key. Returns the number created. */
export async function raiseOverlapFindings(db: SupabaseClient, pairs: OverlapPair[]): Promise<number> {
  if (pairs.length === 0) return 0;
  const rule = await threshold(db);
  if (!rule) return 0;
  const names = await selectInChunks<{ id: string; external_id: string }>("nodes (rule 3, names)", pairs.flatMap((p) => [p.a, p.b]), (chunk) =>
    db.from("nodes").select("id, external_id").in("id", chunk));
  const label = new Map(names.map((n) => [n.id, n.external_id]));
  let created = 0;
  for (const pair of pairs) {
    const idempotencyKey = `RULE_3:${rule.rule.version}:${pair.a}:${pair.b}`;
    const ins = await db.from("findings").insert({
      subject_node_id: pair.a,
      origin: "rule",
      rule_id: rule.rule.id,
      rule_version: rule.rule.version,
      kind: "overlapping_change_scope",
      idempotency_key: idempotencyKey,
      annotation: `${label.get(pair.a)} and ${label.get(pair.b)} change ${pair.shared.length} of the same file${pair.shared.length === 1 ? "" : "s"} (${Math.round(pair.ratio * 100)}% of the smaller change) and share no ticket: ${pair.shared.slice(0, 5).join(", ")}${pair.shared.length > 5 ? ", ..." : ""}.`,
      severity: rule.rule.severity,
    }).select("id").single();
    let findingId: string | undefined;
    if (!ins.error) {
      created++;
      findingId = (ins.data as { id: string }).id;
    } else if (ins.error.code === "23505") {
      const existing = await db.from("findings").select("id").eq("idempotency_key", idempotencyKey).maybeSingle();
      if (existing.error) throw new Error(`findings (rule 3): ${existing.error.message}`);
      findingId = (existing.data as { id: string } | null)?.id;
    } else throw new Error(`findings (rule 3): ${ins.error.message}`);
    if (findingId) await routeAndDeliver(db, findingId, rule.rule.notify as never);
  }
  return created;
}

/** Rule 3 for one pull request whose scope may have changed. */
export async function evaluateOverlapRule(db: SupabaseClient, workspaceId: string, prNodeId: string): Promise<number> {
  return raiseOverlapFindings(db, await overlapPairsFor(db, workspaceId, prNodeId));
}

/** Rule 3 for the whole workspace: the full rescan. */
export async function sweepOverlapRule(db: SupabaseClient, workspaceId: string): Promise<number> {
  return raiseOverlapFindings(db, await overlapPairsAll(db, workspaceId));
}

/** NFR-03: do the two ways of finding pairs agree? */
export async function compareOverlapModes(db: SupabaseClient, workspaceId: string) {
  const full = await overlapPairsAll(db, workspaceId);
  const fullKeys = new Set(full.map((p) => `${p.a}:${p.b}`));
  const prs = await activePulls(db, workspaceId);
  const incremental = new Map<string, OverlapPair>();
  for (const pr of prs) for (const pair of await overlapPairsFor(db, workspaceId, pr.id)) incremental.set(`${pair.a}:${pair.b}`, pair);
  const union = new Set([...fullKeys, ...incremental.keys()]);
  const agree = [...union].filter((key) => fullKeys.has(key) && incremental.has(key)).length;
  return { full: fullKeys.size, incremental: incremental.size, agree, union: union.size, agreement: union.size === 0 ? 1 : agree / union.size };
}
