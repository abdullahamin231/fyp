"use server";

import { revalidatePath } from "next/cache";
import { RULE_COLUMNS, type RuleRow } from "@/lib/data/rules";
import { nextRuleVersion } from "@/lib/domain/rule-version";
import {
  parseWorkflowStateMap,
  proposeWorkflowConfig,
  type ObservedWorkflowPair,
  type WorkflowConfigProposal,
  type WorkflowStateMap,
} from "@/lib/domain/workflow-config";
import { getSessionClient, requireUser } from "./audit";

export interface ProposeWorkflowConfigOutcome {
  ok: boolean;
  proposal?: WorkflowConfigProposal;
  error?: string;
}

export interface ApproveWorkflowConfigOutcome {
  ok: boolean;
  ruleVersion?: number;
  error?: string;
}

interface LinkedPairRow {
  from_node: {
    workspace_id: string;
    type: string;
    status: string | null;
    last_modified: string;
    payload: Record<string, unknown> | null;
  };
  to_node: {
    workspace_id: string;
    type: string;
    status: string | null;
    last_modified: string;
    payload: Record<string, unknown> | null;
  };
}

/**
 * FR-29: Generate a workflow state map and default grace period proposal from
 * observed project history. Nothing is stored until the PM explicitly approves.
 */
export async function proposeWorkflowConfigAction(workspaceId: string): Promise<ProposeWorkflowConfigOutcome> {
  try {
    const client = await getSessionClient();
    await requireUser(client);

    const links = await client
      .from("edges")
      .select(
        "from_node:nodes!edges_from_id_fkey!inner(workspace_id, type, status, last_modified, payload), to_node:nodes!edges_to_id_fkey!inner(workspace_id, type, status, last_modified, payload)",
      )
      .eq("type", "TRACKS")
      .eq("link_state", "active")
      .eq("from_node.workspace_id", workspaceId);
    if (links.error) throw new Error(`edges (workflow proposal): ${links.error.message}`);

    const pairs: ObservedWorkflowPair[] = [];
    for (const row of (links.data ?? []) as unknown as LinkedPairRow[]) {
      const ends = [row.from_node, row.to_node];
      const pr = ends.find((n) => n.type === "PullRequest");
      const ticket = ends.find((n) => n.type === "Ticket");
      if (!pr || !ticket) continue;

      const mergedAt =
        typeof pr.payload?.merged_at === "string"
          ? pr.payload.merged_at
          : pr.status === "merged"
            ? pr.last_modified
            : null;
      const statusCategory =
        typeof ticket.payload?.statusCategory === "string" ? ticket.payload.statusCategory : null;

      pairs.push({
        prStatus: pr.status,
        prMergedAt: mergedAt,
        ticketStatus: ticket.status,
        ticketStatusCategory: statusCategory,
        ticketUpdatedAt: ticket.last_modified,
      });
    }

    return { ok: true, proposal: proposeWorkflowConfig(pairs) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * FR-29: Persist the proposed workflow state map and default grace period only
 * after explicit PM approval.
 */
export async function approveWorkflowConfigAction(
  workspaceId: string,
  approval: { workflowStateMap: WorkflowStateMap; gracePeriodHours: number },
): Promise<ApproveWorkflowConfigOutcome> {
  try {
    if (!Number.isInteger(approval.gracePeriodHours) || approval.gracePeriodHours < 0) {
      return { ok: false, error: "Grace period must be a whole number of hours, zero or more." };
    }

    const client = await getSessionClient();
    await requireUser(client);

    const sanitizedMap = parseWorkflowStateMap(approval.workflowStateMap);
    const updateWs = await client
      .from("workspaces")
      .update({ workflow_state_map: sanitizedMap })
      .eq("id", workspaceId);
    if (updateWs.error) throw new Error(`workspaces (workflow approval): ${updateWs.error.message}`);

    const latest = await client
      .from("rules")
      .select(`${RULE_COLUMNS}, resolution_options`)
      .eq("id", "RULE_2")
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest.error) throw new Error(`rules: ${latest.error.message}`);

    let ruleVersion: number | undefined;
    if (latest.data) {
      const current = latest.data as RuleRow;
      ruleVersion = current.version;
      const next = nextRuleVersion(current, {
        gracePeriodHours: approval.gracePeriodHours,
        severity: current.severity,
        notifyTemplate: current.notify.template,
        active: current.active,
      });
      if ("row" in next) {
        const insert = await client.from("rules").insert(next.row);
        if (insert.error) {
          if (insert.error.code === "23505") {
            return { ok: false, error: "Someone saved RULE_2 first. Reload and try again." };
          }
          throw new Error(`rules: ${insert.error.message}`);
        }
        ruleVersion = next.row.version;
      }
    }

    revalidatePath("/policies");
    return { ok: true, ruleVersion };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
