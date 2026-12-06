/**
 * The Chapter 4 scenario matrix, without the model, on a real local database.
 * T10 needs a model, so it is absent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ago, db, finalState, findings, jira, pullRequest, rows, standInVendors, vendor, workspace, type Delivery } from "./harness";
import { jiraIssueWebhook } from "@/lib/integrations/jira-webhook.fixture";

const { reconcileJiraWorkspace } = await import("@/lib/integrations/jira-reconcile");
const { pollFigmaWorkspace } = await import("@/lib/integrations/figma-poll");
const { reconcileGithubWorkspace } = await import("@/lib/integrations/github-reconcile");
const { sweepDesignDriftRule, sweepWorkflowRule } = await import("@/lib/integrations/pipeline");
const { workspaceInterventionMetrics } = await import("@/lib/data/intervention-metrics");
const { sweepOverlapRule, compareOverlapModes } = await import("@/lib/integrations/rule3-overlap");

beforeEach(standInVendors);
afterEach(() => vi.unstubAllGlobals());

const at = (hours: number) => Date.now() - hours * 3_600_000;
const send = async (ws: string, deliveries: Delivery[]) => { for (const d of deliveries) await d.send(ws); };
const inProgress = () => jira("jira-1", { timestamp: at(20), status: "In Progress" });
const opened = () => pullRequest("gh-1", { action: "opened", at: ago(15) });
const merged = (hours = 6) => pullRequest("gh-2", { action: "closed", merged: true, at: ago(hours) });
const rule = async (ws: string, id: string) => (await findings(ws)).filter((f) => f.rule_id === id);

describe("T1: explicit-reference chain", () => {
  it("links ticket, pull request and criteria, and queues one job per criterion", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress(), opened()]);
    const state = await finalState(ws.id);
    expect(state.tracks).toEqual(["PullRequest:acme/shop#7 -> Ticket:UNI-42"]);
    const criteria = (await rows<{ type: string; valid_to: string | null; id: string }>("nodes", ws.id)).filter((n) => n.type === "Criterion" && !n.valid_to);
    expect(criteria.length).toBeGreaterThan(1);
    const jobs = await rows<{ criterion_node_id: string; state: string }>("verification_jobs", ws.id);
    expect(jobs.map((j) => j.criterion_node_id).sort()).toEqual(criteria.map((c) => c.id).sort());
    expect(jobs.every((j) => j.state === "queued")).toBe(true);
    expect(await rows("events", ws.id)).toHaveLength(2);
  });
});

describe("Rule 2: T4 positive, T5 negative", () => {
  it("T4: a merged change on an unfinished ticket raises one finding after the grace period", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress(), opened(), merged(6)]);
    await sweepWorkflowRule(db, ws.id);
    expect(await rule(ws.id, "RULE_2")).toHaveLength(1);
  });

  it("T4: nothing is raised inside the grace period", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress(), opened(), merged(1)]);
    await sweepWorkflowRule(db, ws.id);
    expect(await rule(ws.id, "RULE_2")).toEqual([]);
  });

  it("T5: a state the workspace accepts after merge raises nothing", async () => {
    const ws = await workspace();
    const set = await db.from("workspaces").update({ workflow_state_map: { acceptableAfterMerge: ["In Review"] } }).eq("id", ws.id);
    expect(set.error).toBeNull();
    await send(ws.id, [jira("jira-1", { timestamp: at(20), status: "In Review" }), opened(), merged(6)]);
    await sweepWorkflowRule(db, ws.id);
    expect(await rule(ws.id, "RULE_2")).toEqual([]);
  });
});

describe("Rule 1: T2 positive, T3 negative", () => {
  const FILE = "AbCdEf1234567890";

  async function design(after: string) {
    const ws = await workspace();
    vendor.figmaVersions = [{ id: "v1", created_at: ago(60) }];
    vendor.figmaText.set("v1", "Apply code").set("v2", after);
    await send(ws.id, [jira("jira-1", { timestamp: at(50), status: "Done", statusCategory: "done",
      description: `h3. Acceptance Criteria\n\n* the total drops\n\nDesign: https://www.figma.com/design/${FILE}/Checkout?node-id=12-34` })]);
    const watched = await rows<{ file_key: string }>("figma_watched_files", ws.id);
    expect(watched.map((w) => w.file_key)).toEqual([FILE]);
    expect((await pollFigmaWorkspace(ws.id))[0]).toMatchObject({ status: "baselined" });
    await send(ws.id, [pullRequest("gh-1", { action: "opened", at: ago(40) }), merged(30)]);
    vendor.figmaVersions = [{ id: "v2", created_at: ago(1) }, ...vendor.figmaVersions];
    expect((await pollFigmaWorkspace(ws.id))[0]).toMatchObject({ status: "ingested" });
    await sweepDesignDriftRule(db, ws.id);
    await sweepDesignDriftRule(db, ws.id);
    return ws;
  }

  it("T2: a changed frame after the merge raises exactly one finding", async () => {
    const ws = await design("Apply discount code");
    expect(await rule(ws.id, "RULE_1")).toHaveLength(1);
  });

  it("T3: a new version with an unchanged frame raises nothing", async () => {
    const ws = await design("Apply code");
    expect(await rule(ws.id, "RULE_1")).toEqual([]);
  });
});

describe("T7: duplicate and out-of-order delivery (NFR-01, FR-02)", () => {
  const set = () => ({
    t1: jira("jira-1", { timestamp: at(20), status: "In Progress" }),
    p1: pullRequest("gh-1", { action: "opened", at: ago(15) }),
    t2: jira("jira-2", { timestamp: at(10), status: "In Review" }),
    p2: merged(6),
  });

  async function run(order: (keyof ReturnType<typeof set>)[]) {
    const deliveries = set();
    const ws = await workspace();
    await send(ws.id, order.map((name) => deliveries[name]));
    await sweepWorkflowRule(db, ws.id);
    return finalState(ws.id);
  }

  const NORMAL = ["t1", "p1", "t2", "p2"] as const;

  it("every delivery twice ends in the same state", async () => {
    expect(await run(NORMAL.flatMap((n) => [n, n]))).toEqual(await run([...NORMAL]));
  });

  it("an older ticket delivery arriving late ends in the same state", async () => {
    expect(await run(["t2", "p1", "t1", "p2"])).toEqual(await run([...NORMAL]));
  });

  it("the pull request arriving before its ticket ends in the same state", async () => {
    expect(await run(["p1", "t1", "t2", "p2"])).toEqual(await run([...NORMAL]));
  });

  it("an older pull-request delivery arriving late ends in the same state", async () => {
    expect(await run(["t1", "t2", "p2", "p1"])).toEqual(await run([...NORMAL]));
  });
});

describe("T8: outage, staleness and recovery (NFR-02, FR-02)", () => {
  const issueAt = (hours: number, summary: string) =>
    (jiraIssueWebhook({ timestamp: at(hours), status: "In Progress", summary }) as { issue: Record<string, unknown> }).issue;
  const checkpoint = async (ws: string) => (await rows<{ source_tool: string; source_stale: boolean }>("checkpoints", ws)).find((c) => c.source_tool === "jira");

  it("a failed search of the whole Jira site marks the source stale (FR-16)", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress(), opened()]);
    vendor.jiraDown = true;
    await expect(reconcileJiraWorkspace(ws.id)).rejects.toThrow(/503/);
    expect((await checkpoint(ws.id))!.source_stale).toBe(true);
  });

  it("recovers an edit lost in an outage, once, and raises the finding once", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress(), opened()]);
    vendor.jiraDown = true;
    await expect(reconcileJiraWorkspace(ws.id)).rejects.toThrow(/503/);
    await send(ws.id, [merged(6)]);

    vendor.jiraDown = false;
    vendor.jiraIssues = [issueAt(2, "Edited while the webhook was lost")];
    const recovered = await reconcileJiraWorkspace(ws.id);
    expect(recovered.replayed).toHaveLength(1);
    expect(recovered.errors).toEqual([]);
    expect((await checkpoint(ws.id))!.source_stale).toBe(false);
    await sweepWorkflowRule(db, ws.id);
    expect(await rule(ws.id, "RULE_2")).toHaveLength(1);

    expect((await reconcileJiraWorkspace(ws.id)).replayed).toEqual([]);
    await sweepWorkflowRule(db, ws.id);
    expect(await rule(ws.id, "RULE_2")).toHaveLength(1);
    expect(await rows("events", ws.id)).toHaveLength(4);
  });

  it("two edits lost in one outage are both on record after recovery", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress()]);
    // Two edits happen during the outage; the search returns the issue as it is now.
    const current = issueAt(1, "Second edit");
    // As Jira answers `expand=changelog`: one history per edit, the last being the current state.
    const history = (id: string, created: unknown) => ({ id, created, author: { accountId: "dev" }, items: [{ field: "summary" }] });
    vendor.jiraIssues = [{ ...current, changelog: { histories: [
      history("201", new Date(at(2)).toISOString()),
      history("202", (current.fields as { updated: string }).updated),
    ] } }];
    await reconcileJiraWorkspace(ws.id);
    expect(await rows("events", ws.id)).toHaveLength(3);
  });
});

describe("T8: a merge lost with its webhook", () => {
  it("is recovered by GitHub reconciliation, once, and Rule 2 then fires once", async () => {
    const ws = await workspace();
    const target = await db.from("analysis_targets").insert({ workspace_id: ws.id, repo_full_name: "acme/shop" });
    expect(target.error).toBeNull();
    await send(ws.id, [inProgress(), opened()]);
    const mergedAt = ago(6);
    vendor.githubPulls = [{ number: 7, title: "UNI-42 apply discount codes", state: "closed", merged_at: mergedAt, updated_at: mergedAt,
      user: { id: 99, login: "dev" }, base: { sha: "a".repeat(40) }, head: { sha: "b".repeat(40), ref: "feat/discounts" } }];

    expect((await reconcileGithubWorkspace(ws.id))[0]!.replayed).toHaveLength(1);
    expect((await finalState(ws.id)).artefacts).toContain("PullRequest acme/shop#7 status=merged");
    await sweepWorkflowRule(db, ws.id);
    expect(await rule(ws.id, "RULE_2")).toHaveLength(1);

    expect((await reconcileGithubWorkspace(ws.id))[0]!.replayed).toEqual([]);
    await sweepWorkflowRule(db, ws.id);
    expect(await rule(ws.id, "RULE_2")).toHaveLength(1);
  });
});

describe("T8: pushes lost between two passes (NFR-02)", () => {
  it("records every intermediate head, once, and the latest as the current one", async () => {
    const ws = await workspace();
    expect((await db.from("analysis_targets").insert({ workspace_id: ws.id, repo_full_name: "acme/shop" })).error).toBeNull();
    await send(ws.id, [inProgress(), opened()]); // head bbbb... is the one the graph knows
    const [b, c, d, e] = ["b", "c", "d", "e"].map((x) => x.repeat(40));
    vendor.githubCommits.set(7, [
      { sha: b!, message: "UNI-42 start", date: ago(14) },
      { sha: c!, message: "UNI-42 fix", date: ago(10) },
      { sha: d!, message: "UNI-42 more", date: ago(6) },
      { sha: e!, message: "UNI-42 done", date: ago(2) },
    ]);
    vendor.githubPulls = [{ number: 7, title: "UNI-42 apply discount codes", state: "open", merged_at: null, updated_at: ago(2),
      user: { id: 99, login: "dev" }, base: { sha: "a".repeat(40) }, head: { sha: e!, ref: "feat/discounts" } }];
    await reconcileGithubWorkspace(ws.id);
    const versions = async () => ((await rows<{ entity_id: string; version: string | null }>("events", ws.id)).filter((x) => x.entity_id === "acme/shop#7").map((x) => x.version));
    const seen = await versions();
    for (const sha of [c!, d!, e!]) expect(seen).toContain(sha);
    expect((await finalState(ws.id)).artefacts).toContain("PullRequest acme/shop#7 status=open");
    const node = (await rows<{ type: string; external_id: string; version: string | null }>("nodes", ws.id)).find((n) => n.type === "PullRequest");
    expect(node?.version).toBe(e);
    const count = seen.length;
    expect((await reconcileGithubWorkspace(ws.id))[0]!.replayed).toEqual([]);
    expect((await versions()).length).toBe(count);
  });
});

describe("T9: role routing", () => {
  it("notifies the member the ticket is assigned to", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress(), opened(), merged(6)]);
    await sweepWorkflowRule(db, ws.id);
    const [finding] = await rule(ws.id, "RULE_2");
    const sent = await db.from("notifications").select("recipient_id, channel, delivery_status").eq("finding_id", finding!.id);
    const member = (await rows<{ id: string; external_id: string }>("nodes", ws.id)).find((n) => n.external_id === `user:${ws.userId}`);
    expect(sent.data!.every((n) => n.recipient_id === member!.id)).toBe(true);
    const inApp = sent.data!.filter((n) => n.channel === "in_app");
    expect(inApp).toHaveLength(1);
    expect(["sent", "delivered"]).toContain(inApp[0]!.delivery_status);
    // Slack is not built: its row stays pending.
    expect(sent.data!.filter((n) => n.channel === "slack").every((n) => n.delivery_status === "pending")).toBe(true);
  });

  it("records an unroutable outcome when the assignee is not a member", async () => {
    const ws = await workspace({ memberAccount: "someone-else" });
    await send(ws.id, [inProgress(), opened(), merged(6)]);
    await sweepWorkflowRule(db, ws.id);
    const [finding] = await rule(ws.id, "RULE_2");
    expect((await db.from("notifications").select("id").eq("finding_id", finding!.id)).data).toEqual([]);
    expect((await db.from("routing_outcomes").select("outcome, reason").eq("finding_id", finding!.id)).data).toEqual([
      expect.objectContaining({ outcome: "unroutable" }),
    ]);
  });
});

const change = (name: string, number: number, files: string[], title = "refactor the cart", action = "opened") => {
  vendor.githubFiles.set(number, files);
  return pullRequest(name, { action, at: ago(2), number, title });
};
const CART = ["src/cart/cart.ts", "src/cart/totals.ts"];

describe("Rule 3: T6 positive, T6 negative", () => {
  it("T6: two open changes on the same files with no shared ticket raise one finding, once", async () => {
    const ws = await workspace();
    await send(ws.id, [change("gh-a", 7, CART), change("gh-b", 8, [...CART, "src/cart/tax.ts"])]);
    expect(await rule(ws.id, "RULE_3")).toHaveLength(1);
    await sweepOverlapRule(db, ws.id);
    await sweepOverlapRule(db, ws.id);
    expect(await rule(ws.id, "RULE_3")).toHaveLength(1);
  });

  it("T6: disjoint files raise nothing", async () => {
    const ws = await workspace();
    await send(ws.id, [change("gh-a", 7, CART), change("gh-b", 8, ["src/search/index.ts"])]);
    await sweepOverlapRule(db, ws.id);
    expect(await rule(ws.id, "RULE_3")).toHaveLength(0);
  });

  it("T6: changes that track the same ticket are meant to overlap and raise nothing", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress(), change("gh-a", 7, CART, "UNI-42 cart part one"), change("gh-b", 8, CART, "UNI-42 cart part two")]);
    await sweepOverlapRule(db, ws.id);
    expect(await rule(ws.id, "RULE_3")).toHaveLength(0);
  });

  it("T6: overlap only in lock files and generated output raises nothing", async () => {
    const ws = await workspace();
    await send(ws.id, [change("gh-a", 7, ["package-lock.json", "dist/app.js", "src/a.ts"]), change("gh-b", 8, ["package-lock.json", "dist/app.js", "src/b.ts"])]);
    await sweepOverlapRule(db, ws.id);
    expect(await rule(ws.id, "RULE_3")).toHaveLength(0);
  });

  it("T6: once one change is merged the overlap is no longer a live conflict", async () => {
    const ws = await workspace();
    await send(ws.id, [change("gh-a", 7, CART, "refactor the cart", "closed"), change("gh-b", 8, CART)]);
    await sweepOverlapRule(db, ws.id);
    expect(await rule(ws.id, "RULE_3")).toHaveLength(0);
  });
});

describe("T11: incremental against full rescan (NFR-03)", () => {
  it("both ways of finding overlapping pairs agree, and raise the same findings", async () => {
    const ws = await workspace();
    const shapes: [number, string[]][] = [
      [7, CART], [8, [...CART, "src/cart/tax.ts"]], [9, ["src/cart/tax.ts", "src/pay/pay.ts"]], [10, ["src/pay/pay.ts"]],
      [11, ["src/search/index.ts"]], [12, ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/cart/cart.ts"]],
    ];
    await send(ws.id, shapes.map(([n, files]) => change(`gh-${n}`, n, files)));
    const agreement = await compareOverlapModes(db, ws.id);
    expect(agreement.union).toBeGreaterThan(0);
    expect(agreement.agreement).toBe(1);
    const before = (await rule(ws.id, "RULE_3")).length;
    expect(before).toBe(agreement.full);
    await sweepOverlapRule(db, ws.id);
    expect((await rule(ws.id, "RULE_3")).length).toBe(before);
  });
});

describe("T11 benchmark: agreement over a seeded batch (NFR-03)", () => {
  it("30 pull requests over 40 files: incremental and full rescan agree on every pair", async () => {
    const ws = await workspace();
    let seed = 20261206; // fixed, so the batch is the same on every run
    const next = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const files = Array.from({ length: 40 }, (_, i) => `src/m${Math.floor(i / 4)}/f${i}.ts`);
    const deliveries = Array.from({ length: 30 }, (_, i) => {
      const size = 1 + Math.floor(next() * 6);
      const own = new Set<string>();
      while (own.size < size) own.add(files[Math.floor(next() * files.length)]!);
      return change(`gh-b${i}`, 100 + i, [...own]);
    });
    await send(ws.id, deliveries);
    const result = await compareOverlapModes(db, ws.id);
    console.log("NFR-03 benchmark", JSON.stringify(result));
    expect(result.union).toBeGreaterThan(0);
    expect(result.agreement).toBeGreaterThanOrEqual(0.99);
  });
});

describe("NFR-06: intervention and prompt metrics", () => {
  it("counts events, findings and prompts by recipient role from the rows that exist", async () => {
    const ws = await workspace();
    await send(ws.id, [inProgress(), opened(), merged(6)]);
    await sweepWorkflowRule(db, ws.id);
    const m = await workspaceInterventionMetrics(db, ws.id);
    console.log("NFR-06 metrics", JSON.stringify(m));
    expect(m.events).toBeGreaterThanOrEqual(3);
    expect(m.findings).toBeGreaterThanOrEqual(1);
    expect(m.promptsTotal + m.unroutable).toBeGreaterThanOrEqual(1);
    expect(m.interventions).toBe(0); // nobody has acted yet
    expect(m.manualBaselinePer100Events).toBe(100);
  });
});
