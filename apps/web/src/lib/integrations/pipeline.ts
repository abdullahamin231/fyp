/**
 * What happens to a webhook after it has been verified and recorded:
 *
 *   Jira issue event   -> ingest_jira_issue (migration 00036): Ticket node and its
 *                         Criterion nodes (created, changed, retired), or a
 *                         Requirement node for an `nfr`-labelled issue; changed
 *                         criteria are re-queued on every tracking PR
 *                      -> re-resolve pull requests that named this key before it existed
 *   GitHub PR event    -> deterministic linker (link_pull_request_event, migration 00015):
 *                         PullRequest node + TRACKS edge to each ticket it names
 *                      -> verification job per criterion of the linked ticket,
 *                         pinned to the delivery's base/head commit pair
 *                      -> role edges (people.ts): Jira assignee/reporter, PR author/assignees
 *                         -> Person nodes, written before Rule 2 so findings can route (FR-14)
 *   GitHub PR merge    -> IMPLEMENTS edge to each design constraining a tracked ticket,
 *                         carrying the design version at that moment (Rule 1)
 *   either             -> Rule 2, workflow-state inconsistency, on the affected links
 *
 * Both rules have a grace period, so the poll loop also sweeps them: a finding
 * can become due while nothing is arriving.
 *
 * Everything here runs with the service-role client inside the webhook request,
 * so a provider event shows up as graph changes, findings and queued
 * verification work straight away.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { extractJiraKeys } from "@unify/contracts";
import { asRecord, text } from "./common";
import { projectKeyOf } from "./checkpoints";
import { guessCategory, jiraIssueSync } from "./jira-issue";
import { pullRequestCommits, pullRequestFiles, type GithubCommit } from "./github";
import { evaluateOverlapRule, recordPullRequestFiles } from "./rule3-overlap";
import type { FigmaRef } from "./figma-design";
import { insertEdge, linkFigmaRefs, watchReferencedFiles } from "./figma-sync";
import { getProviderToken } from "./tokens";
import { selectInChunks } from "@/lib/data/chunk";
import { rerouteUnroutableAround, routeAndDeliver } from "@/lib/data/route-finding";
import { githubPullRequestActors, jiraIssueActors } from "./actors";
import { syncRoleEdges } from "./people";
import { isAcceptableAfterMerge, parseWorkflowStateMap, type WorkflowStateMap } from "@/lib/domain/workflow-config";

/** Project prefixes of the tickets this workspace already has, e.g. ["UNI"]. */
async function workspaceProjectKeys(db: SupabaseClient, workspaceId: string): Promise<string[] | null> {
  const { data, error } = await db.from("nodes").select("external_id").eq("workspace_id", workspaceId).eq("type", "Ticket");
  if (error) throw new Error(`nodes (tickets): ${error.message}`);
  const prefixes = new Set((data ?? []).map((row) => String(row.external_id).split("-")[0]!));
  // No tickets yet: accept any prefix so the keys are still recorded on the event
  // (an unknown key never creates an edge, and is re-resolved when the ticket arrives).
  return prefixes.size ? [...prefixes] : null;
}

export { upsertNormalizedEvents } from "./events";

// ---------------------------------------------------------------------------
// Jira -> Ticket node
// ---------------------------------------------------------------------------

export type TicketResult = {
  kind: "ticket" | "nfr";
  nodeId: string;
  key: string;
  relinked: number;
  criteria: { created: string[]; changed: string[]; unchanged: string[]; retired: string[]; jobIds: string[] } | null;
  figma: { watched: string[]; designLinks: number };
};

/**
 * Bring the graph in line with one Jira issue: Ticket + criteria, or a
 * Requirement for an `nfr`-labelled issue (see jira-issue.ts and the
 * `ingest_jira_issue` function, migration 00036). New and changed criteria are
 * queued for verification on every PR that tracks the ticket, in the same
 * transaction.
 */
export async function ingestJiraIssue(
  db: SupabaseClient,
  workspaceId: string,
  eventId: string,
  body: Record<string, unknown>,
  criteriaField: string | null,
  occurredAt: string,
): Promise<TicketResult | null> {
  const issue = jiraIssueSync(body, criteriaField, occurredAt);
  if (!issue) return null;
  const { data, error } = await db.rpc("ingest_jira_issue", {
    p_workspace_id: workspaceId,
    p_event_id: eventId,
    p_issue: issue,
  });
  if (error) throw new Error(`Could not ingest Jira issue ${issue.key}: ${error.message}`);
  const result = data as { kind: "ticket" | "nfr"; nodeId?: string; skipped?: boolean; criteria?: TicketResult["criteria"] };
  if (result.skipped || !result.nodeId) return null;
  if (result.kind === "ticket") {
    // FR-14: role edges must exist before Rule 2 runs, or its findings route as unroutable.
    const { actors, assigneeKnown } = jiraIssueActors(body);
    const sync = await syncRoleEdges(db, workspaceId, result.nodeId, actors, assigneeKnown, "jira:assignee");
    // New edges may give an earlier unroutable finding someone to notify.
    if (sync.created > 0) await rerouteUnroutableAround(db, result.nodeId);
  }
  const relinked = result.kind === "ticket" ? await relinkUnknownKey(db, workspaceId, issue.key, result.nodeId) : 0;
  const refs = (issue.payload.figmaRefs as FigmaRef[] | undefined) ?? [];
  const watched = refs.length ? await watchReferencedFiles(db, workspaceId, refs) : [];
  const designLinks = refs.length ? await linkFigmaRefs(db, workspaceId) : 0;
  return { kind: result.kind, nodeId: result.nodeId, key: issue.key, relinked, criteria: result.criteria ?? null, figma: { watched, designLinks } };
}

/**
 * A PR may have named this key before the ticket was ingested (outcome
 * `unknown_key`). The key was kept on that PR's event, so link it now.
 */
async function relinkUnknownKey(db: SupabaseClient, workspaceId: string, key: string, ticketNodeId: string): Promise<number> {
  const { data: events, error } = await db
    .from("events")
    .select("event_id, entity_id")
    .eq("workspace_id", workspaceId)
    .eq("source_tool", "github")
    .eq("entity_type", "PullRequest")
    // jsonb containment needs a JSON literal; supabase-js would format a JS array
    // as a Postgres array literal here.
    .filter("references", "cs", JSON.stringify([{ entityId: key }]));
  if (error) throw new Error(`events (re-resolve ${key}): ${error.message}`);
  let linked = 0;
  for (const prExternalId of new Set((events ?? []).map((e) => e.entity_id as string))) {
    const pr = await db
      .from("nodes")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("type", "PullRequest")
      .eq("external_id", prExternalId)
      .maybeSingle();
    if (pr.error || !pr.data) continue;
    const ins = await db.from("edges").insert({
      from_id: pr.data.id,
      to_id: ticketNodeId,
      type: "TRACKS",
      source_class: "observed",
      confidence: 1.0,
      resolver: "explicit-reference",
      metadata: { key, resolvedLater: true },
    });
    if (!ins.error) linked++;
    else if (ins.error.code !== "23505") throw new Error(`edges (re-resolve ${key}): ${ins.error.message}`);
  }
  return linked;
}

// ---------------------------------------------------------------------------
// Verification queue (migration 00013/00017)
// ---------------------------------------------------------------------------

const SHA40 = /^[0-9a-f]{40}$/;

export interface EnqueueResult {
  /** Job ids returned by `enqueue_verification`, one per criterion. */
  jobIds: string[];
  criterionNodeIds: string[];
}

/**
 * Queue a verification job for every criterion of the given tickets, pinned to
 * one commit pair.
 *
 * The RPC is idempotent by construction (00017): a queued/running job for the
 * same (criterion, base, head) is returned rather than duplicated, and a new
 * job is only created once the previous one finished. A malformed or missing
 * SHA pair is skipped rather than coerced — a packet without a pinned revision
 * pair is meaningless (FR-06, §22.2).
 */
export async function enqueueVerificationForTickets(
  db: SupabaseClient,
  input: {
    workspaceId: string;
    ticketKeys: string[];
    baseCommit: string | null | undefined;
    headCommit: string | null | undefined;
  },
): Promise<EnqueueResult> {
  const { baseCommit, headCommit } = input;
  if (!baseCommit || !headCommit || !SHA40.test(baseCommit) || !SHA40.test(headCommit)) {
    return { jobIds: [], criterionNodeIds: [] };
  }
  if (input.ticketKeys.length === 0) return { jobIds: [], criterionNodeIds: [] };

  // One exact-prefix query per key: `or(...)` value quoting for keys
  // containing `/` and `-` is a PostgREST foot-gun, and a delivery names at
  // most a handful of tickets.
  const criterionNodeIds: string[] = [];
  for (const key of input.ticketKeys) {
    const { data, error } = await db
      .from("nodes")
      .select("id")
      .eq("workspace_id", input.workspaceId)
      .eq("type", "Criterion")
      .is("valid_to", null)
      .like("external_id", `${key}/AC-%`);
    if (error) throw new Error(`Could not load criteria for ${key}: ${error.message}`);
    for (const row of (data ?? []) as { id: string }[]) {
      if (!criterionNodeIds.includes(row.id)) criterionNodeIds.push(row.id);
    }
  }
  const jobIds: string[] = [];
  for (const criterionNodeId of criterionNodeIds) {
    const { data, error: rpcError } = await db.rpc("enqueue_verification", {
      p_criterion_node_id: criterionNodeId,
      p_base_commit: baseCommit,
      p_head_commit: headCommit,
    });
    if (rpcError) throw new Error(`Could not enqueue verification: ${rpcError.message}`);
    if (typeof data === "string") jobIds.push(data);
  }
  return { jobIds, criterionNodeIds };
}

// ---------------------------------------------------------------------------
// GitHub pull request -> linker
// ---------------------------------------------------------------------------

export type LinkResult = {
  status: "duplicate_event" | "no_key" | "processed";
  eventId: string;
  prNodeId?: string;
  keys?: { key: string; status: string }[];
  /** The delivery is older than the state already stored (00048). */
  stale?: boolean;
};

export async function linkPullRequestFromGithub(
  db: SupabaseClient,
  workspaceId: string,
  deliveryId: string,
  payload: Record<string, unknown>,
  rawHash: string,
  receivedAt: Date,
  commits: GithubCommit[] = [],
): Promise<LinkResult> {
  const pr = asRecord(payload.pull_request);
  const repo = text(asRecord(payload.repository).full_name) ?? "unknown";
  // GitHub sends the PR number as a JSON number, so text() (strings only) would miss it.
  const number = String(payload.number ?? pr.number ?? "0");
  const head = asRecord(pr.head);
  const title = text(pr.title) ?? "";
  const branch = text(head.ref) ?? "";
  const state = pr.merged === true ? "merged" : (text(pr.state) ?? "open");
  const keys = extractJiraKeys({ title, branch, body: text(pr.body), commits }, await workspaceProjectKeys(db, workspaceId));

  const { data, error } = await db.rpc("link_pull_request_event", {
    p_workspace_id: workspaceId,
    p_delivery_id: deliveryId,
    p_action: text(payload.action) ?? "unknown",
    p_actor: text(asRecord(payload.sender).login) ?? "github",
    p_occurred_at: text(pr.updated_at) ?? receivedAt.toISOString(),
    p_raw_hash: rawHash,
    p_pr: { repo, number: Number(number) || 0, title, branch, headSha: text(head.sha), state },
    p_keys: keys,
  });
  if (error) throw new Error(`Linker failed: ${error.message}`);
  return data as LinkResult;
}

/**
 * PR actions whose delivery leaves the code at a state worth verifying: a new
 * or changed head, or a reopen. Closed/merged deliveries change state, not the
 * commit pair; the enqueue RPC's (criterion, base, head) key handles the rest.
 */
const VERIFIABLE_ACTIONS = new Set(["opened", "synchronize", "reopened"]);

export interface PullRequestOutcome {
  linking: LinkResult;
  findingsCreated?: number;
  verification?: EnqueueResult;
  commitsRead: number | "unavailable";
}

/**
 * Everything a pull-request delivery does, for a webhook and a reconciliation
 * replay alike: read the PR's commits (best effort, with the workspace token),
 * link it, record the design a merge was built against, evaluate the rules, and
 * queue verification for the linked criteria.
 */
export async function processPullRequestDelivery(
  db: SupabaseClient,
  input: { workspaceId: string; deliveryId: string; payload: Record<string, unknown>; rawHash: string; receivedAt: Date },
  deps: { commits?: (repo: string, number: number) => Promise<GithubCommit[]>; files?: (repo: string, number: number) => Promise<string[]> } = {},
): Promise<PullRequestOutcome> {
  const { workspaceId, deliveryId, payload } = input;
  const pr = asRecord(payload.pull_request);
  const repo = text(asRecord(payload.repository).full_name);
  const number = Number(payload.number ?? pr.number);
  let commits: GithubCommit[] = [];
  let commitsRead: number | "unavailable" = "unavailable";
  if (repo && number) {
    try {
      const read =
        deps.commits ?? (async (r: string, n: number) => pullRequestCommits((await getProviderToken(workspaceId, "github")).accessToken, r, n));
      commits = await read(repo, number);
      commitsRead = commits.length;
    } catch {
      // Without a token or with the API down, the title, branch and body still link.
    }
  }

  const linking = await linkPullRequestFromGithub(db, workspaceId, deliveryId, payload, input.rawHash, input.receivedAt, commits);
  const outcome: PullRequestOutcome = { linking, commitsRead };
  // Only the merge delivery itself: a later delivery about a merged PR would record a later
  // design version as the one it was built against. Written first, because a redelivery is a
  // duplicate event and would not get here again.
  const mergedAt = payload.action === "closed" && pr.merged === true ? text(pr.merged_at) : null;
  if (linking.prNodeId && mergedAt) await recordDesignAtMerge(db, linking.prNodeId, mergedAt);
  // An old delivery names old assignees and an old head: acting on either would undo newer state.
  if (linking.prNodeId && !linking.stale) {
    const { actors, assigneesKnown } = githubPullRequestActors(payload);
    const sync = await syncRoleEdges(db, workspaceId, linking.prNodeId, actors, assigneesKnown, "github:pr-assignee");
    if (sync.created > 0) await rerouteUnroutableAround(db, linking.prNodeId);
  }
  // Rule 3 (FR-12): the files this pull request changes. Not read for a stale delivery, which
  // describes an older head. Without a token or with the API down the scope is left as it was.
   if (linking.prNodeId && !linking.stale && repo && number) {
    try {
      const readFiles =
        deps.files ?? (async (r: string, n: number) => pullRequestFiles((await getProviderToken(workspaceId, "github")).accessToken, r, n));
      await recordPullRequestFiles(db, workspaceId, linking.prNodeId, repo, await readFiles(repo, number));
    } catch {
      // The delivery is still linked and the other rules still run.
    }
  }
  if (linking.prNodeId) {
    outcome.findingsCreated = await evaluateWorkflowRule(db, linking.prNodeId);
    // On every delivery: a reopened pull request can bring an old overlap back, and the key makes a repeat harmless.
    outcome.findingsCreated += await evaluateOverlapRule(db, workspaceId, linking.prNodeId);
    if (mergedAt) outcome.findingsCreated += await evaluateDesignDriftRule(db, linking.prNodeId);
  }
  const action = text(payload.action) ?? "unknown";
  if (linking.prNodeId && !linking.stale && VERIFIABLE_ACTIONS.has(action) && linking.keys) {
    outcome.verification = await enqueueVerificationForTickets(db, {
      workspaceId,
      ticketKeys: linking.keys.map((key) => key.key),
      baseCommit: text(asRecord(pr.base).sha) ?? text(payload.base_sha),
      headCommit: text(asRecord(pr.head).sha) ?? text(payload.head_sha),
    });
  }
  return outcome;
}

// ---------------------------------------------------------------------------
// Rule 2: workflow-state inconsistency (FR-12)
// ---------------------------------------------------------------------------

/** Links read per request by the rule sweeps. */
const SWEEP_BATCH = 200;

type NodeRow = { id: string; workspace_id?: string; type: string; external_id: string; status: string | null; last_modified: string; payload: Record<string, unknown> };

/** How a ticket and a pull request disagree about the state of the work, if they do. */
function workflowCase(pr: Pick<NodeRow, "status">, ticket: Pick<NodeRow, "status" | "payload">): "merged_not_done" | "done_not_merged" | null {
  const category = String(ticket.payload?.statusCategory ?? guessCategory(ticket.status) ?? "");
  if (pr.status === "merged" && category !== "done") return "merged_not_done";
  if (category === "done" && pr.status === "open") return "done_not_merged";
  return null;
}

/**
 * For every active TRACKS link touching `nodeId`, check whether the ticket and
 * the pull request disagree about the state of the work:
 *   A. the PR is merged but the ticket is not Done
 *   B. the ticket is Done but the PR is still open
 * Each case produces at most one finding per link (idempotency key, FR-15),
 * once it has stood for the rule record's grace period and the ticket's Jira
 * project is CURRENT: the record's sourceFreshness guard, so a sweep never
 * raises a finding from a ticket state that reconciliation has failed to refresh.
 */
export async function evaluateWorkflowRule(db: SupabaseClient, nodeId: string): Promise<number> {
  // The latest version decides, including whether the rule is paused: filtering
  // on active first would fall back to an older version after a pause.
  const rule = await db.from("rules").select("id, version, grace_period_hours, severity, active, notify").eq("id", "RULE_2").order("version", { ascending: false }).limit(1).maybeSingle();
  if (rule.error) throw new Error(`rules: ${rule.error.message}`);
  if (!rule.data?.active) return 0;
  // A finding delayed by the grace period is reachable because the poll loop runs sweepWorkflowRule.
  const graceHours = rule.data.grace_period_hours ?? 0;

  const links = await db
    .from("edges")
    .select("id, from_id, to_id")
    .eq("type", "TRACKS")
    .eq("link_state", "active")
    .or(`from_id.eq.${nodeId},to_id.eq.${nodeId}`);
  if (links.error) throw new Error(`edges (rule 2): ${links.error.message}`);

  let created = 0;
  let sourceNotCurrent = 0;
  const stateMaps = new Map<string, WorkflowStateMap>();
  for (const link of links.data ?? []) {
    const nodes = await db.from("nodes").select("id, workspace_id, type, external_id, status, last_modified, payload").in("id", [link.from_id, link.to_id]);
    if (nodes.error) throw new Error(`nodes (rule 2): ${nodes.error.message}`);
    const pr = (nodes.data as NodeRow[]).find((n) => n.type === "PullRequest");
    const ticket = (nodes.data as NodeRow[]).find((n) => n.type === "Ticket");
    if (!pr || !ticket) continue;

    const ticketStatus = ticket.status ?? "unknown";
    const kase = workflowCase(pr, ticket);
    if (!kase) continue;
    if (kase === "merged_not_done" && ticket.workspace_id) {
      let stateMap = stateMaps.get(ticket.workspace_id);
      if (!stateMap) {
        const ws = await db.from("workspaces").select("workflow_state_map").eq("id", ticket.workspace_id).maybeSingle();
        if (ws.error) throw new Error(`workspaces (rule 2): ${ws.error.message}`);
        stateMap = parseWorkflowStateMap((ws.data as { workflow_state_map?: unknown } | null)?.workflow_state_map);
        stateMaps.set(ticket.workspace_id, stateMap);
      }
      if (isAcceptableAfterMerge(ticket.status, stateMap)) continue;
    }
    const since = kase === "merged_not_done" ? pr.last_modified : ticket.last_modified;
    if ((Date.now() - new Date(since).getTime()) / 3_600_000 < graceHours) continue;

    // The work-item source must be CURRENT. No checkpoint row means freshness was
    // never observed, which is not CURRENT either (the same reading as Rule 1).
    const checkpoint = await db.from("checkpoints").select("source_stale")
      .eq("workspace_id", ticket.workspace_id ?? "").eq("source_tool", "jira").eq("resource_id", projectKeyOf(ticket.external_id))
      .maybeSingle();
    if (checkpoint.error) throw new Error(`checkpoints (rule 2): ${checkpoint.error.message}`);
    if (!checkpoint.data || (checkpoint.data as { source_stale: boolean }).source_stale) {
      sourceNotCurrent++;
      continue;
    }

    const annotation =
      kase === "merged_not_done"
        ? `${pr.external_id} was merged but ${ticket.external_id} is still "${ticketStatus}".`
        : `${ticket.external_id} is marked "${ticketStatus}" but its pull request ${pr.external_id} is still open.`;
    const idempotencyKey = `RULE_2:${rule.data.version}:${pr.id}:${ticket.id}:${kase}`;
    const ins = await db.from("findings").insert({
      subject_node_id: ticket.id,
      origin: "rule",
      rule_id: rule.data.id,
      rule_version: rule.data.version,
      kind: "workflow_state_inconsistency",
      idempotency_key: idempotencyKey,
      annotation,
      severity: rule.data.severity,
    }).select("id").single();
    let findingId: string | undefined;
    if (!ins.error) {
      created++;
      findingId = (ins.data as { id: string }).id;
    } else if (ins.error.code === "23505") {
      // Replay: the finding exists, but an earlier attempt may have died before routing it.
      const existing = await db.from("findings").select("id").eq("idempotency_key", idempotencyKey).maybeSingle();
      if (existing.error) throw new Error(`findings (rule 2): ${existing.error.message}`);
      findingId = (existing.data as { id: string } | null)?.id;
    } else throw new Error(`findings (rule 2): ${ins.error.message}`);
    // FR-14: every finding is routed or recorded as unroutable, never silent. Idempotent on replay.
    if (findingId) await routeAndDeliver(db, findingId, rule.data.notify);
  }
  if (sourceNotCurrent > 0) {
    // Due but held back: say so, or a finding that never appears looks like a rule that never ran.
    console.warn(JSON.stringify({ message: "rule 2 skipped due links", nodeId, sourceNotCurrent }));
  }
  return created;
}

/**
 * Re-evaluate Rule 2 for every workspace link that could now be past its grace
 * period. Each batch of links arrives with both endpoints, so a workspace whose
 * links all agree costs one request. Returns the number of findings created.
 */
export async function sweepWorkflowRule(db: SupabaseClient, workspaceId: string): Promise<number> {
  type End = Pick<NodeRow, "id" | "type" | "status" | "payload">;
  const tickets = new Set<string>();
  for (let from = 0; ; from += SWEEP_BATCH) {
    const links = await db
      .from("edges")
      .select("id, from_node:nodes!edges_from_id_fkey!inner(id, type, status, payload, workspace_id), to_node:nodes!edges_to_id_fkey!inner(id, type, status, payload)")
      .eq("type", "TRACKS")
      .eq("link_state", "active")
      .eq("from_node.workspace_id", workspaceId)
      .order("id")
      .range(from, from + SWEEP_BATCH - 1);
    if (links.error) throw new Error(`edges (rule 2 sweep): ${links.error.message}`);
    const rows = (links.data ?? []) as unknown as { from_node: End; to_node: End }[];
    for (const row of rows) {
      const ends = [row.from_node, row.to_node];
      const pr = ends.find((n) => n.type === "PullRequest");
      const ticket = ends.find((n) => n.type === "Ticket");
      if (pr && ticket && workflowCase(pr, ticket)) tickets.add(ticket.id);
    }
    if (rows.length < SWEEP_BATCH) break;
  }
  let created = 0;
  for (const ticketId of tickets) created += await evaluateWorkflowRule(db, ticketId);
  return created;
}

// ---------------------------------------------------------------------------
// Rule 1: design drift after a merge (FR-12)
// ---------------------------------------------------------------------------

const DESIGN_TYPES = ["DesignArtifact", "DesignConstraint"];
/** Link provenance that may support a rule finding (FR-05). */
const DECISIVE_SOURCES = ["observed", "derived"];

/**
 * Design nodes only hold the current version, so what a merge was built against
 * has to be written down when it happens: `pull request -IMPLEMENTS-> design`,
 * for every design that constrains a ticket the pull request tracks.
 *
 * The edge is a historical fact. An existing one (active or dismissed) is left
 * exactly as it is, so `metadata.designVersion` never changes after the write.
 */
async function recordDesignAtMerge(db: SupabaseClient, prNodeId: string, mergedAt: string): Promise<void> {
  const tracks = await db.from("edges").select("to_id")
    .eq("from_id", prNodeId).eq("type", "TRACKS").eq("link_state", "active").in("source_class", DECISIVE_SOURCES);
  if (tracks.error) throw new Error(`edges (rule 1, tracked tickets): ${tracks.error.message}`);
  const ticketIds = ((tracks.data ?? []) as { to_id: string }[]).map((e) => e.to_id);
  if (ticketIds.length === 0) return;

  const constrains = await db.from("edges").select("from_id")
    .in("to_id", ticketIds).eq("type", "CONSTRAINS").eq("link_state", "active").in("source_class", DECISIVE_SOURCES);
  if (constrains.error) throw new Error(`edges (rule 1, constraining designs): ${constrains.error.message}`);
  const designs = await selectInChunks<{ id: string; version: string | null }>(
    "nodes (rule 1, designs)",
    ((constrains.data ?? []) as { from_id: string }[]).map((e) => e.from_id),
    (chunk) => db.from("nodes").select("id, version").in("id", chunk).in("type", DESIGN_TYPES).is("valid_to", null),
  );

  for (const design of designs) {
    if (!design.version) continue;
    await insertEdge(db, {
      from_id: prNodeId,
      to_id: design.id,
      type: "IMPLEMENTS",
      source_class: "derived",
      confidence: 1,
      resolver: "pr-merge:design-at-merge",
      metadata: { designVersion: design.version, mergedAt },
    });
  }
}

type DriftNode = {
  id: string;
  workspace_id: string;
  type: string;
  external_id: string;
  version: string | null;
  status: string | null;
  payload: Record<string, unknown> | null;
};

/**
 * For every active IMPLEMENTS link between a pull request and a design touching
 * `nodeId` (either end), raise a finding when the design has moved on since the
 * merge, the grace period has passed, the Figma file is current and the
 * constraint's content actually differs. One finding per (link, changed content).
 *
 * The rule record's `delta.changeKind` guard (formatting-only or generated code
 * changes) is NOT applied: ingestion has no changed-file data. The design-side
 * content hash is the check against cosmetic edits instead.
 *
 * A drifted pair that cannot be judged is skipped and counted in a warning.
 */
export async function evaluateDesignDriftRule(db: SupabaseClient, nodeId: string): Promise<number> {
  const rule = await db.from("rules").select("id, version, grace_period_hours, severity, active, notify").eq("id", "RULE_1").order("version", { ascending: false }).limit(1).maybeSingle();
  if (rule.error) throw new Error(`rules: ${rule.error.message}`);
  if (!rule.data?.active) return 0;
  const graceHours = rule.data.grace_period_hours ?? 0;

  const links = await db
    .from("edges")
    .select("id, from_id, to_id, source_class, metadata")
    .eq("type", "IMPLEMENTS")
    .eq("link_state", "active")
    .or(`from_id.eq.${nodeId},to_id.eq.${nodeId}`);
  if (links.error) throw new Error(`edges (rule 1): ${links.error.message}`);
  const rows = (links.data ?? []) as { from_id: string; to_id: string; source_class: string; metadata: Record<string, unknown> | null }[];
  const nodes = await selectInChunks<DriftNode>(
    "nodes (rule 1)",
    rows.flatMap((link) => [link.from_id, link.to_id]),
    (chunk) => db.from("nodes").select("id, workspace_id, type, external_id, version, status, payload").in("id", chunk),
  );
  const byId = new Map(nodes.map((node) => [node.id, node]));

  const skipped = { noRecordedVersion: 0, sourceNotCurrent: 0, wholeFileLink: 0, missingSnapshot: 0 };
  let created = 0;
  for (const link of rows) {
    const ends = [byId.get(link.from_id), byId.get(link.to_id)];
    const pr = ends.find((n) => n?.type === "PullRequest");
    const design = ends.find((n) => n && DESIGN_TYPES.includes(n.type));
    // The analyser also writes IMPLEMENTS, from a pull request to code symbols and tests.
    if (!pr || !design) continue;
    if (pr.status !== "merged" || !DECISIVE_SOURCES.includes(link.source_class)) continue;
    const builtAgainst = text(link.metadata?.designVersion);
    const mergedAt = text(link.metadata?.mergedAt);
    if (!builtAgainst || !mergedAt) {
      skipped.noRecordedVersion++;
      continue;
    }
    if (!design.version || design.version === builtAgainst) continue;
    // Written so that an unreadable timestamp does not pass.
    if (!((Date.now() - Date.parse(mergedAt)) / 3_600_000 >= graceHours)) continue;

    // No checkpoint row means freshness was never observed, which is not CURRENT either.
    const checkpoint = await db.from("checkpoints").select("source_stale")
      .eq("workspace_id", design.workspace_id).eq("source_tool", "figma").eq("resource_id", String(design.payload?.fileKey ?? ""))
      .maybeSingle();
    if (checkpoint.error) throw new Error(`checkpoints (rule 1): ${checkpoint.error.message}`);
    if (!checkpoint.data || (checkpoint.data as { source_stale: boolean }).source_stale) {
      skipped.sourceNotCurrent++;
      continue;
    }

    // A whole-file snapshot is hashed by its version id, so it cannot tell a real change from a cosmetic one.
    if (design.type !== "DesignConstraint") {
      skipped.wholeFileLink++;
      continue;
    }
    const snapshots = await db.from("artifact_snapshots").select("version, content_hash")
      .eq("node_id", design.id).in("version", [builtAgainst, design.version]);
    if (snapshots.error) throw new Error(`artifact_snapshots (rule 1): ${snapshots.error.message}`);
    const hashes = new Map(((snapshots.data ?? []) as { version: string; content_hash: string }[]).map((s) => [s.version, s.content_hash]));
    const before = hashes.get(builtAgainst);
    const after = hashes.get(design.version);
    if (!before || !after) {
      skipped.missingSnapshot++;
      continue;
    }
    if (before === after) continue;

    // Keyed on the content, not the version: Figma gives every frame a new version whenever
    // anything in the file changes, and the same drift must not be reported again.
    const idempotencyKey = `RULE_1:${rule.data.version}:${pr.id}:${design.id}:${after}`;
    const ins = await db.from("findings").insert({
      subject_node_id: design.id,
      origin: "rule",
      rule_id: rule.data.id,
      rule_version: rule.data.version,
      kind: "design_version_drift",
      idempotency_key: idempotencyKey,
      annotation: `Design "${text(design.payload?.name) ?? design.external_id}" changed after ${pr.external_id} was merged on ${mergedAt}: built against Figma version ${builtAgainst}, now ${design.version}.`,
      severity: rule.data.severity,
    }).select("id").single();
    let findingId: string | undefined;
    if (!ins.error) {
      created++;
      findingId = (ins.data as { id: string }).id;
    } else if (ins.error.code === "23505") {
      // Replay: the finding exists, but an earlier attempt may have died before routing it.
      const existing = await db.from("findings").select("id").eq("idempotency_key", idempotencyKey).maybeSingle();
      if (existing.error) throw new Error(`findings (rule 1): ${existing.error.message}`);
      findingId = (existing.data as { id: string } | null)?.id;
    } else throw new Error(`findings (rule 1): ${ins.error.message}`);
    // FR-14: every finding is routed or recorded as unroutable, never silent. Idempotent on replay.
    if (findingId) await routeAndDeliver(db, findingId, rule.data.notify);
  }
  if (Object.values(skipped).some((count) => count > 0)) {
    console.warn(JSON.stringify({ message: "rule 1 skipped drifted pairs", nodeId, ...skipped }));
  }
  return created;
}

/** Rule 1 for those of `designIds` that an earlier merge was recorded against. */
export async function evaluateDesignDriftFor(db: SupabaseClient, designIds: string[]): Promise<number> {
  const links = await selectInChunks<{ to_id: string }>("edges (rule 1)", designIds, (chunk) =>
    db.from("edges").select("to_id").eq("type", "IMPLEMENTS").eq("link_state", "active").in("to_id", chunk));
  let created = 0;
  for (const designId of new Set(links.map((link) => link.to_id))) created += await evaluateDesignDriftRule(db, designId);
  return created;
}

/**
 * Re-evaluate Rule 1 for every workspace design that has moved on from a version
 * some merge recorded, so a pair that crosses its grace period with no further
 * activity is still caught. Returns the number of findings created.
 */
export async function sweepDesignDriftRule(db: SupabaseClient, workspaceId: string): Promise<number> {
  const moved = new Set<string>();
  for (let from = 0; ; from += SWEEP_BATCH) {
    const links = await db
      .from("edges")
      .select("id, metadata, design:nodes!edges_to_id_fkey!inner(id, type, version, workspace_id)")
      .eq("type", "IMPLEMENTS")
      .eq("link_state", "active")
      .eq("design.workspace_id", workspaceId)
      .in("design.type", DESIGN_TYPES)
      .order("id")
      .range(from, from + SWEEP_BATCH - 1);
    if (links.error) throw new Error(`edges (rule 1 sweep): ${links.error.message}`);
    const rows = (links.data ?? []) as unknown as { metadata: Record<string, unknown> | null; design: { id: string; version: string | null } }[];
    for (const row of rows) {
      if (row.design.version !== row.metadata?.designVersion) moved.add(row.design.id);
    }
    if (rows.length < SWEEP_BATCH) break;
  }
  let created = 0;
  for (const designId of moved) created += await evaluateDesignDriftRule(db, designId);
  return created;
}
