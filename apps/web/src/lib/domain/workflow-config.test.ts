import { describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeSupabase } from "@/test/fake-supabase";
import {
  isAcceptableAfterMerge,
  parseWorkflowStateMap,
  proposeWorkflowConfig,
} from "./workflow-config";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fake.client }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { approveWorkflowConfigAction, proposeWorkflowConfigAction } = await import(
  "@/lib/actions/workflow-config"
);

const WS = "ws-1";

describe("FR-29 workflow config proposal", () => {
  it("derives acceptable post-merge states and p75 grace period from history", () => {
    const proposal = proposeWorkflowConfig([
      {
        prStatus: "merged",
        prMergedAt: "2026-11-10T00:00:00.000Z",
        ticketStatus: "Done",
        ticketStatusCategory: "done",
        ticketUpdatedAt: "2026-11-10T02:00:00.000Z",
      },
      {
        prStatus: "merged",
        prMergedAt: "2026-11-10T00:00:00.000Z",
        ticketStatus: "Done",
        ticketStatusCategory: "done",
        ticketUpdatedAt: "2026-11-10T06:00:00.000Z",
      },
      {
        prStatus: "merged",
        prMergedAt: "2026-11-10T00:00:00.000Z",
        ticketStatus: "In Review",
        ticketStatusCategory: "indeterminate",
        ticketUpdatedAt: "2026-11-10T01:00:00.000Z",
      },
      {
        prStatus: "merged",
        prMergedAt: "2026-11-10T00:00:00.000Z",
        ticketStatus: "QA",
        ticketStatusCategory: "indeterminate",
        ticketUpdatedAt: "2026-11-10T01:00:00.000Z",
      },
    ]);

    expect(proposal.workflowStateMap.acceptableAfterMerge).toEqual(["In Review", "QA"]);
    expect(proposal.defaultGracePeriodHours).toBe(6);
    expect(proposal.observedPairs).toBe(4);
  });

  it("falls back to 4h grace period when no completed transitions exist", () => {
    const proposal = proposeWorkflowConfig([]);
    expect(proposal.workflowStateMap.acceptableAfterMerge).toEqual([]);
    expect(proposal.defaultGracePeriodHours).toBe(4);
  });

  it("matches acceptableAfterMerge case-insensitively", () => {
    const map = parseWorkflowStateMap({ acceptableAfterMerge: [" In Review ", "QA", "QA"] });
    expect(map.acceptableAfterMerge).toEqual(["In Review", "QA"]);
    expect(isAcceptableAfterMerge("in review", map)).toBe(true);
    expect(isAcceptableAfterMerge("In Progress", map)).toBe(false);
  });
});

describe("FR-29 PM approval gate", () => {
  it("generates a proposal without storing anything until the PM approves", async () => {
    fake = fakeSupabase({
      user: { id: "pm-1" },
      tables: {
        workspaces: [{ id: WS, workflow_state_map: { acceptableAfterMerge: [] } }],
        rules: [
          {
            id: "RULE_2",
            version: 1,
            edge_type: "IMPLEMENTS",
            trigger: { on: "node.updated", entityType: "PullRequest" },
            guards: [],
            condition: "",
            grace_period_hours: 4,
            produces: "workflow_state_inconsistency",
            severity: "medium",
            notify: { channels: ["in_app"], roles: ["developer"], hops: 2, template: "rule_2_workflow_state_inconsistency" },
            resolution_options: ["acknowledge", "resolve", "dispute"],
            active: true,
          },
        ],
        nodes: [
          { id: "pr-1", workspace_id: WS, type: "PullRequest", status: "merged", last_modified: "2026-11-10T00:00:00.000Z", payload: { merged_at: "2026-11-10T00:00:00.000Z" } },
          { id: "UNI-1", workspace_id: WS, type: "Ticket", status: "Done", last_modified: "2026-11-10T06:00:00.000Z", payload: { statusCategory: "done" } },
          { id: "pr-2", workspace_id: WS, type: "PullRequest", status: "merged", last_modified: "2026-11-11T00:00:00.000Z", payload: { merged_at: "2026-11-11T00:00:00.000Z" } },
          { id: "UNI-2", workspace_id: WS, type: "Ticket", status: "QA", last_modified: "2026-11-11T01:00:00.000Z", payload: { statusCategory: "indeterminate" } },
        ],
        edges: [
          { id: "e1", from_id: "pr-1", to_id: "UNI-1", type: "TRACKS", link_state: "active" },
          { id: "e2", from_id: "pr-2", to_id: "UNI-2", type: "TRACKS", link_state: "active" },
        ],
      },
    });

    const proposed = await proposeWorkflowConfigAction(WS);
    expect(proposed.ok).toBe(true);
    expect(proposed.proposal?.workflowStateMap.acceptableAfterMerge).toEqual(["QA"]);
    expect(proposed.proposal?.defaultGracePeriodHours).toBe(6);

    // Nothing stored before approval.
    expect(fake.tables.workspaces[0].workflow_state_map).toEqual({ acceptableAfterMerge: [] });
    expect(fake.tables.rules).toHaveLength(1);

    const approved = await approveWorkflowConfigAction(WS, {
      workflowStateMap: proposed.proposal!.workflowStateMap,
      gracePeriodHours: proposed.proposal!.defaultGracePeriodHours,
    });
    expect(approved).toEqual({ ok: true, ruleVersion: 2 });
    expect(fake.tables.workspaces[0].workflow_state_map).toEqual({ acceptableAfterMerge: ["QA"] });
    expect(fake.tables.rules).toHaveLength(2);
    expect(fake.tables.rules[1].grace_period_hours).toBe(6);
  });
});
