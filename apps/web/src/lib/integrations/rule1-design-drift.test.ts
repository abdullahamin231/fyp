/**
 * Rule 1 through the real entry points: a Figma version is projected, a merge
 * delivery is processed, a newer version is projected, and the rules are swept.
 * Only the database is a stand-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeSupabase } from "@/test/fake-supabase";
import { projectFigmaFile } from "./figma-design";
import { syncFigmaDesign } from "./figma-sync";
import { evaluateDesignDriftRule, processPullRequestDelivery, sweepDesignDriftRule } from "./pipeline";

const WS = "ws-1";
const KEY = "AbCdEf1234567890";
const FRAME = `figma:${KEY}:12:34`;
const MERGED_AT = "2026-11-10T00:00:00Z";
const NOTIFY = { channels: ["in_app"], roles: ["developer", "designer"], hops: 2, template: "rule_1_design_version_drift" };

let fake: FakeSupabase;
let warned: ReturnType<typeof vi.spyOn>;

const at = (hoursAfterMerge: number) => vi.setSystemTime(Date.parse(MERGED_AT) + hoursAfterMerge * 3_600_000);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(-1);
  warned = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  warned.mockRestore();
});

function world(ref: { nodeId: string | null } = { nodeId: "12:34" }) {
  fake = fakeSupabase({
    tables: {
      rules: [{ id: "RULE_1", version: 1, grace_period_hours: 24, severity: "high", active: true, notify: NOTIFY }],
      nodes: [
        { id: "t7", workspace_id: WS, type: "Ticket", external_id: "UNI-7", status: "Done", valid_to: null, last_modified: MERGED_AT, payload: { statusCategory: "done", figmaRefs: [{ fileKey: KEY, ...ref }] } },
        { id: "ada", workspace_id: WS, type: "Person", external_id: "user:ada", valid_to: null, payload: { role: "developer" } },
      ],
      edges: [{ id: "assigned", from_id: "ada", to_id: "t7", type: "ASSIGNED_TO", link_state: "active", valid_to: null }],
      checkpoints: [],
      findings: [],
      notifications: [],
      routing_outcomes: [],
    },
    defaults: { edges: { link_state: "active", valid_to: null } },
    unique: { findings: ["idempotency_key"], edges: ["from_id", "to_id", "type"] },
    rpc: {
      // What migration 00015 writes: the PR node and one TRACKS edge per key.
      link_pull_request_event: (args) => {
        const pull = args.p_pr as { repo: string; number: number; state: string };
        const nodes = fake.tables.nodes!;
        if (!nodes.some((n) => n.id === "pr")) {
          nodes.push({ id: "pr", workspace_id: WS, type: "PullRequest", external_id: `${pull.repo}#${pull.number}`, status: pull.state, valid_to: null, last_modified: MERGED_AT, payload: {} });
        }
        if (!fake.tables.edges!.some((e) => e.type === "TRACKS")) {
          fake.tables.edges!.push({ id: "tracks", from_id: "pr", to_id: "t7", type: "TRACKS", source_class: "observed", link_state: "active", valid_to: null });
        }
        return { status: "processed", eventId: `github:${String(args.p_delivery_id)}`, prNodeId: "pr", keys: [] };
      },
    },
  });
}

/** One Figma version whose frame says `words`. `eventId: null` is what a baseline poll passes. */
async function publish(version: string, words: string, eventId: string | null = `ev-${version}`) {
  const file = {
    name: "Checkout",
    document: { children: [{ name: "Cart", children: [{ id: "12:34", name: "Discount code", type: "FRAME", children: [{ type: "TEXT", name: "Label", characters: words }] }] }] },
  };
  await syncFigmaDesign(fake.client as never, WS, KEY, projectFigmaFile(KEY, file, version), eventId);
}

/** The checkpoint a successful poll records after projecting. */
const figmaCurrent = (stale = false) => {
  fake.tables.checkpoints = [{ workspace_id: WS, source_tool: "figma", resource_id: KEY, source_stale: stale }];
};

async function deliver(deliveryId: string, action = "closed", pull: Record<string, unknown> = {}) {
  return processPullRequestDelivery(
    fake.client as never,
    {
      workspaceId: WS,
      deliveryId,
      payload: {
        action,
        number: 3,
        pull_request: { number: 3, title: "UNI-7 discounts", state: "closed", merged: true, merged_at: MERGED_AT, head: { sha: "b".repeat(40), ref: "f" }, ...pull },
        repository: { full_name: "acme/shop" },
      },
      rawHash: "h",
      receivedAt: new Date(),
    },
    { commits: async () => [] },
  );
}

/** A design at v1, current, with a pull request merged against it. */
async function merged(ref?: { nodeId: string | null }) {
  world(ref);
  await publish("v1", "Discount code");
  figmaCurrent();
  at(0);
  await deliver("merge");
}

const implementsEdges = () => fake.tables.edges!.filter((e) => e.type === "IMPLEMENTS");
const frameId = () => fake.tables.nodes!.find((n) => n.external_id === FRAME)!.id as string;
/** The finding key for the frame's content as snapshotted at `version`. */
const keyAt = (version: string) =>
  `RULE_1:1:pr:${frameId()}:${String(fake.tables.artifact_snapshots!.find((s) => s.node_id === frameId() && s.version === version)!.content_hash)}`;
const sweep = () => sweepDesignDriftRule(fake.client as never, WS);
const warnings = () => warned.mock.calls.map((call: unknown[]) => JSON.parse(String(call[0])) as Record<string, number>);

describe("Rule 1: the design version a merge was built against", () => {
  it("is recorded on an IMPLEMENTS edge when the merge is delivered", async () => {
    await merged();
    expect(implementsEdges()).toEqual([
      expect.objectContaining({
        from_id: "pr", to_id: frameId(), source_class: "derived", confidence: 1, resolver: "pr-merge:design-at-merge",
        metadata: { designVersion: "v1", mergedAt: MERGED_AT },
      }),
    ]);
  });

  it("is never rewritten, by a repeated merge delivery or a later one", async () => {
    await merged();
    await publish("v2", "Promo code");
    await deliver("merge-again");
    await deliver("edited-later", "edited");
    expect(implementsEdges().map((e) => e.metadata)).toEqual([{ designVersion: "v1", mergedAt: MERGED_AT }]);
  });

  it("is not recorded from a later delivery about an already merged pull request", async () => {
    world();
    await publish("v1", "Discount code");
    await deliver("edited-later", "edited");
    expect(implementsEdges()).toEqual([]);
  });

  it("is not recorded for a pull request closed without merging", async () => {
    world();
    await publish("v1", "Discount code");
    await deliver("closed", "closed", { merged: false, merged_at: null });
    expect(implementsEdges()).toEqual([]);
  });

  it.each(["TRACKS", "CONSTRAINS"])("is not derived from a dismissed %s link", async (type) => {
    world();
    await publish("v1", "Discount code");
    if (type === "TRACKS") {
      fake.tables.edges!.push({ id: "tracks", from_id: "pr", to_id: "t7", type, source_class: "observed", link_state: "dismissed", valid_to: null });
    } else {
      fake.tables.edges!.find((e) => e.type === type)!.link_state = "dismissed";
    }
    await deliver("merge");
    expect(implementsEdges()).toEqual([]);
  });
});

describe("Rule 1: design drift after a merge", () => {
  it("raises one routed finding on the design node once the grace period has passed", async () => {
    await merged();
    await publish("v2", "Promo code");
    at(25);
    expect(await sweep()).toBe(1);
    expect(fake.tables.findings).toEqual([
      expect.objectContaining({
        subject_node_id: frameId(), kind: "design_version_drift", severity: "high", origin: "rule",
        rule_id: "RULE_1", rule_version: 1, idempotency_key: keyAt("v2"),
      }),
    ]);
    expect(fake.tables.notifications).toEqual([expect.objectContaining({ recipient_id: "ada", delivery_status: "sent" })]);
  });

  it("raises nothing inside the grace period", async () => {
    await merged();
    await publish("v2", "Promo code");
    at(23);
    expect(await sweep()).toBe(0);
    expect(fake.tables.findings).toEqual([]);
  });

  it("raises it from the Figma sync itself when the design moves after the window", async () => {
    await merged();
    at(30);
    await publish("v2", "Promo code");
    expect(fake.tables.findings).toHaveLength(1);
  });

  it("can be evaluated from the pull-request node as well", async () => {
    await merged();
    await publish("v2", "Promo code");
    at(25);
    expect(await evaluateDesignDriftRule(fake.client as never, "pr")).toBe(1);
  });

  it("does not fire when the new version left the frame's content unchanged (T3)", async () => {
    await merged();
    await publish("v2", "Discount code");
    at(25);
    expect(await sweep()).toBe(0);
    expect(fake.tables.findings).toEqual([]);
    expect(warned).not.toHaveBeenCalled();
  });

  it("does not fire while the Figma file is stale, and does once it is current again", async () => {
    await merged();
    await publish("v2", "Promo code");
    figmaCurrent(true);
    at(25);
    expect(await sweep()).toBe(0);
    expect(warnings()).toEqual([expect.objectContaining({ sourceNotCurrent: 1 })]);
    figmaCurrent();
    expect(await sweep()).toBe(1);
  });

  it("does not fire when freshness was never observed", async () => {
    await merged();
    await publish("v2", "Promo code");
    fake.tables.checkpoints = [];
    at(25);
    expect(await sweep()).toBe(0);
  });

  it("raises one finding however often it is evaluated", async () => {
    await merged();
    await publish("v2", "Promo code");
    at(25);
    expect(await sweep()).toBe(1);
    expect(await sweep()).toBe(0);
    expect(fake.tables.findings).toHaveLength(1);
    expect(fake.tables.notifications).toHaveLength(1);
  });

  it("treats a further change to the frame as a second finding", async () => {
    await merged();
    await publish("v2", "Promo code");
    at(25);
    await sweep();
    await publish("v3", "Voucher code");
    expect(fake.tables.findings!.map((f) => f.idempotency_key)).toEqual([keyAt("v2"), keyAt("v3")]);
  });

  it("raises nothing more when later file versions leave the drifted frame as it was", async () => {
    await merged();
    await publish("v2", "Promo code");
    at(25);
    await sweep();
    await publish("v3", "Promo code");
    await publish("v4", "Promo code");
    expect(await sweep()).toBe(0);
    expect(fake.tables.findings).toHaveLength(1);
    expect(fake.tables.notifications).toHaveLength(1);
  });

  it("does nothing, without error, when no merge recorded a design", async () => {
    world();
    await publish("v1", "Discount code");
    await publish("v2", "Promo code");
    figmaCurrent();
    at(25);
    expect(await sweep()).toBe(0);
    expect(await evaluateDesignDriftRule(fake.client as never, frameId())).toBe(0);
  });

  it.each(["dismissed", "revoked"])("is not evaluated over a %s link", async (state) => {
    await merged();
    implementsEdges()[0]!.link_state = state;
    await publish("v2", "Promo code");
    at(25);
    expect(await sweep()).toBe(0);
    expect(await evaluateDesignDriftRule(fake.client as never, frameId())).toBe(0);
  });

  it("ignores the analyser's IMPLEMENTS links to code", async () => {
    await merged();
    fake.tables.nodes!.push({ id: "sym", workspace_id: WS, type: "CodeSymbol", external_id: "acme/shop:f", version: "b", payload: {} });
    fake.tables.edges!.push({ id: "code", from_id: "pr", to_id: "sym", type: "IMPLEMENTS", source_class: "derived", link_state: "active" });
    at(25);
    expect(await evaluateDesignDriftRule(fake.client as never, "pr")).toBe(0);
    expect(warned).not.toHaveBeenCalled();
  });

  it("does nothing while the rule is paused", async () => {
    await merged();
    fake.tables.rules![0]!.active = false;
    await publish("v2", "Promo code");
    at(25);
    expect(await sweep()).toBe(0);
  });
});

describe("Rule 1: pairs that cannot be judged are skipped and counted", () => {
  it("counts a missing snapshot, as for a version projected without an event", async () => {
    world();
    await publish("v1", "Discount code", null);
    figmaCurrent();
    at(0);
    await deliver("merge");
    await publish("v2", "Promo code");
    at(25);
    expect(await sweep()).toBe(0);
    expect(warnings()).toEqual([expect.objectContaining({ missingSnapshot: 1 })]);
  });

  it("counts a link to a whole file, whose snapshot hash is only its version", async () => {
    await merged({ nodeId: null });
    await publish("v2", "Promo code");
    at(25);
    expect(await sweep()).toBe(0);
    expect(warnings()).toEqual([expect.objectContaining({ wholeFileLink: 1 })]);
  });

  it("counts a manual link that records no design version", async () => {
    world();
    await publish("v1", "Discount code");
    fake.tables.nodes!.push({ id: "pr", workspace_id: WS, type: "PullRequest", external_id: "acme/shop#3", status: "merged", payload: {} });
    fake.tables.edges!.push({ id: "manual", from_id: "pr", to_id: frameId(), type: "IMPLEMENTS", source_class: "observed", link_state: "active", metadata: { manual: true } });
    at(25);
    expect(await sweep()).toBe(0);
    expect(warnings()).toEqual([expect.objectContaining({ noRecordedVersion: 1 })]);
  });
});
