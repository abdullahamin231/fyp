/**
 * NFR-06: how much human attention the system asks for, reported per workspace
 * and separately by role, with no target. Everything is counted from rows that
 * already exist, so there is nothing to instrument and nothing to forget.
 *
 *   events         every vendor event ingested (`events`)
 *   prompts        notifications sent to a person about a finding (`notifications`),
 *                  split by the recipient's role; an unroutable finding is a
 *                  prompt to nobody and is counted apart
 *   interventions  human actions recorded against findings and links (`audit_log`)
 *
 * The all-manual baseline is the comparison the proposal asks for: with no
 * system, a person would look at every event, so 100 interventions per 100
 * events. It is an assumption, stated in the report, not a measurement.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectInChunks } from "./chunk";

export interface InterventionMetrics {
  events: number;
  findings: number;
  prompts: Record<string, number>;
  promptsTotal: number;
  unroutable: number;
  interventions: number;
  /** Interventions per 100 ingested events; null with no events. */
  interventionsPer100Events: number | null;
  /** Prompts per finding, by recipient role; null with no findings. */
  promptsPerFinding: Record<string, number> | null;
  manualBaselinePer100Events: 100;
}

/** Pure part, so the arithmetic is tested without a database. */
export function summarise(input: {
  events: number;
  findings: number;
  promptRoles: string[];
  unroutable: number;
  interventions: number;
}): InterventionMetrics {
  const prompts: Record<string, number> = {};
  for (const role of input.promptRoles) prompts[role] = (prompts[role] ?? 0) + 1;
  const per = (n: number, of: number) => Math.round((n / of) * 100) / 100;
  return {
    events: input.events,
    findings: input.findings,
    prompts,
    promptsTotal: input.promptRoles.length,
    unroutable: input.unroutable,
    interventions: input.interventions,
    interventionsPer100Events: input.events === 0 ? null : per(input.interventions * 100, input.events),
    promptsPerFinding: input.findings === 0 ? null : Object.fromEntries(Object.entries(prompts).map(([role, n]) => [role, per(n, input.findings)])),
    manualBaselinePer100Events: 100,
  };
}


export async function workspaceInterventionMetrics(db: SupabaseClient, workspaceId: string): Promise<InterventionMetrics> {
  const events = await db.from("events").select("event_id", { count: "exact", head: true }).eq("workspace_id", workspaceId);
  if (events.error) throw new Error(`events: ${events.error.message}`);
  const nodes = await db.from("nodes").select("id, type").eq("workspace_id", workspaceId);
  if (nodes.error) throw new Error(`nodes: ${nodes.error.message}`);
  const nodeIds = ((nodes.data ?? []) as { id: string }[]).map((n) => n.id);

  const findings = await selectInChunks<{ id: string }>("findings", nodeIds, (chunk) => db.from("findings").select("id").in("subject_node_id", chunk));
  const findingIds = findings.map((f) => f.id);
  const notifications = await selectInChunks<{ recipient_id: string }>("notifications", findingIds, (chunk) =>
    db.from("notifications").select("recipient_id").in("finding_id", chunk));
  const recipients = await selectInChunks<{ id: string; payload: { role?: string } | null }>("people", [...new Set(notifications.map((n) => n.recipient_id))], (chunk) =>
    db.from("nodes").select("id, payload").in("id", chunk));
  const role = new Map(recipients.map((p) => [p.id, p.payload?.role ?? "unknown"]));
  const unroutable = await selectInChunks<{ id: string }>("routing_outcomes", findingIds, (chunk) => db.from("routing_outcomes").select("id").in("finding_id", chunk));
  const audit = await selectInChunks<{ id: string }>("audit_log", nodeIds, (chunk) => db.from("audit_log").select("id").in("actor_id", chunk));

  return summarise({
    events: events.count ?? 0,
    findings: findings.length,
    promptRoles: notifications.map((n) => role.get(n.recipient_id) ?? "unknown"),
    unroutable: unroutable.length,
    interventions: audit.length,
  });
}
