/**
 * FR-18 acceptance: every lifecycle transition is accepted or rejected as
 * specified, and each accepted one appears in the audit log. Drives the server
 * action over an in-memory database stand-in.
 *
 * The expected table is written out here rather than read from the contracts
 * package, so a change to the lifecycle has to be made in two places.
 */
import { describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeSupabase } from "@/test/fake-supabase";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fake.client }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { transitionFindingAction } = await import("@/lib/actions/findings");

const STATES = ["open", "acknowledged", "resolved", "disputed", "suppressed", "superseded"] as const;
const ACTIONS = {
  acknowledge: { to: "acknowledged", audit: "finding_acknowledged", from: ["open"] },
  resolve: { to: "resolved", audit: "finding_resolved", from: ["open", "acknowledged", "disputed"] },
  dispute: { to: "disputed", audit: "finding_disputed", from: ["open", "acknowledged"] },
  suppress: { to: "suppressed", audit: "finding_suppressed", from: ["open", "acknowledged"] },
  reopen: { to: "open", audit: "finding_reopened", from: ["acknowledged", "resolved", "disputed", "suppressed"] },
} as const;

type Action = keyof typeof ACTIONS;

function world(state: string) {
  fake = fakeSupabase({
    user: { id: "reviewer", email: "reviewer@example.com" },
    tables: {
      findings: [{ id: "f1", state, annotation: "criterion contradicted", severity: "high", verdict_id: "v1", superseded_by_id: null }],
      nodes: [],
      audit_log: [],
    },
    rpc: { finding_workspace: () => "ws-1" },
  });
}

const cases = STATES.flatMap((state) => (Object.keys(ACTIONS) as Action[]).map((action) => [state, action] as const));

describe("FR-18: every state and action", () => {
  it.each(cases)("from %s, %s", async (state, action) => {
    world(state);
    const spec = ACTIONS[action];
    const allowed = (spec.from as readonly string[]).includes(state);
    const outcome = await transitionFindingAction("f1", action, "because");
    expect(outcome.ok, outcome.error).toBe(allowed);
    expect(fake.tables.findings![0]!.state).toBe(allowed ? spec.to : state);
    if (allowed) {
      expect(fake.tables.audit_log).toEqual([
        expect.objectContaining({
          finding_id: "f1",
          action: spec.audit,
          reason: "because",
          evidence_snapshot: expect.objectContaining({ from: state, to: spec.to }),
        }),
      ]);
    } else {
      expect(fake.tables.audit_log).toEqual([]);
    }
  });

  it("refuses every action without a reason", async () => {
    for (const action of Object.keys(ACTIONS) as Action[]) {
      world(ACTIONS[action].from[0]);
      expect((await transitionFindingAction("f1", action, "   ")).ok).toBe(false);
      expect(fake.tables.audit_log).toEqual([]);
    }
  });

  it("keeps one audit row per step over a whole life", async () => {
    world("open");
    const steps: Action[] = ["acknowledge", "resolve", "reopen", "dispute", "reopen", "suppress", "reopen"];
    for (const [i, action] of steps.entries()) {
      expect((await transitionFindingAction("f1", action, `step ${i}`)).ok).toBe(true);
    }
    expect(fake.tables.audit_log!.map((row) => [row.action, row.reason])).toEqual(
      steps.map((action, i) => [ACTIONS[action].audit, `step ${i}`]),
    );
  });
});
