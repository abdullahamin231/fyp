import { describe, expect, it } from "vitest";
import type { ExplorerEdge, ExplorerNode } from "@/lib/domain/graph";
import type { GraphNodeKind, LinkEligibility } from "@/lib/types";
import { connectedGroups, groupedLayout, hideKinds, pickGroup } from "./clusters";

function node(id: string, kind: GraphNodeKind, kindLabel: string, finding = false): ExplorerNode {
  return {
    id,
    label: `DEMO · ${id}`,
    kind,
    x: 0,
    y: 0,
    kindLabel,
    subtitle: "DEMO",
    meta: kindLabel,
    description: "",
    locator: id,
    fields: [],
    action: "View",
    ...(finding ? { findingId: `f-${id}`, conflict: true } : {}),
  };
}

function edge(from: string, to: string, eligibility: LinkEligibility = "system-confirmed"): ExplorerEdge {
  return { from, to, label: "REFERENCES", eligible: eligibility !== "inferred", eligibility, confidence: 1, provenance: "explicit" };
}

// Chain 1: KAN-1 → AC-1 → PR-7 → code foo() ← test_foo; Chain 2: KAN-2 → PR-9 (with a conflict); a loner.
const nodes = [
  node("KAN-1", "requirement", "Jira Ticket"),
  node("KAN-1/AC-1", "requirement", "Criterion"),
  node("PR-7", "pr", "Pull Request"),
  node("foo()", "code", "Code Symbol"),
  node("test_foo", "test", "Test Case"),
  node("KAN-2", "requirement", "Jira Ticket"),
  node("PR-9", "pr", "Pull Request", true),
  node("Frame 3", "design", "Figma Frame"),
];
const edges = [
  edge("KAN-1/AC-1", "KAN-1"),
  edge("PR-7", "KAN-1"),
  edge("PR-7", "foo()"),
  edge("test_foo", "foo()", "inferred"),
  edge("PR-9", "KAN-2"),
];

describe("hideKinds", () => {
  const shown = hideKinds(nodes, edges);

  it("removes code symbols and every edge touching them", () => {
    expect(shown.nodes.map((n) => n.id)).not.toContain("foo()");
    expect(shown.edges.some((e) => e.from === "foo()" || e.to === "foo()")).toBe(false);
  });

  it("keeps a pull request and its test connected through the hidden symbol", () => {
    const bridge = shown.edges.find((e) => e.via);
    expect(bridge).toMatchObject({ from: "PR-7", to: "test_foo", label: "VERIFIES", via: ["foo()"] });
  });

  it("gives the bridge the weaker link's eligibility, never a stronger one", () => {
    expect(shown.edges.find((e) => e.via)?.eligibility).toBe("inferred");
  });

  it("adds no bridge where the two ends are already linked", () => {
    const withDirect = hideKinds(nodes, [...edges, edge("PR-7", "test_foo")]);
    expect(withDirect.edges.filter((e) => [e.from, e.to].sort().join() === "PR-7,test_foo")).toHaveLength(1);
  });
});

describe("connectedGroups", () => {
  const shown = hideKinds(nodes, edges);
  const groups = connectedGroups(shown.nodes, shown.edges);

  it("puts linked nodes in one group and separates unlinked chains", () => {
    const linked = groups.filter((g) => !g.unlinked).map((g) => [...g.nodeIds].sort());
    expect(linked).toContainEqual(["KAN-1", "KAN-1/AC-1", "PR-7", "test_foo"]);
    expect(linked).toContainEqual(["KAN-2", "PR-9"]);
  });

  it("orders groups with conflicts first, and names them by their tickets", () => {
    expect(groups[0]).toMatchObject({ title: "KAN-2", conflicts: 1 });
    expect(groups[1]?.title).toBe("KAN-1");
  });

  it("collects nodes with no links into one Unlinked group, last", () => {
    expect(groups.at(-1)).toMatchObject({ unlinked: true, nodeIds: ["Frame 3"] });
  });
});

describe("groupedLayout", () => {
  const shown = hideKinds(nodes, edges);
  const groups = connectedGroups(shown.nodes, shown.edges);
  const { positions, frames } = groupedLayout(shown.nodes, shown.edges, groups);

  it("places every node inside its own group's frame", () => {
    for (const group of groups) {
      const frame = frames.find((f) => f.id === group.id)!;
      for (const id of group.nodeIds) {
        const p = positions.get(id)!;
        expect(Math.abs(p.x - frame.x)).toBeLessThan(frame.width / 2);
        expect(Math.abs(p.y - frame.y)).toBeLessThan(frame.height / 2);
      }
    }
  });

  it("never overlaps two frames", () => {
    for (const a of frames) {
      for (const b of frames) {
        if (a === b) continue;
        const apart = Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2;
        expect(apart).toBe(true);
      }
    }
  });

  it("reads the chain left to right inside a group: ticket, criterion, pull request, test", () => {
    const x = (id: string) => positions.get(id)!.x;
    expect(x("KAN-1")).toBeLessThan(x("KAN-1/AC-1"));
    expect(x("KAN-1/AC-1")).toBeLessThan(x("PR-7"));
    expect(x("PR-7")).toBeLessThan(x("test_foo"));
  });

  it("lays out a single group alone for the one-group view", () => {
    const one = groupedLayout(shown.nodes, shown.edges, [groups[1]!]);
    expect(one.frames).toHaveLength(1);
    expect([...one.positions.keys()].sort()).toEqual([...groups[1]!.nodeIds].sort());
  });
});

describe("pickGroup", () => {
  const group = (id: string, nodeIds: string[]) => ({
    id, title: id, subtitle: "", nodeIds, edgeCount: 0, conflicts: 0, unlinked: false,
  });
  const groups = [group("A", ["A", "B"]), group("C", ["C", "D", "E"])];

  it("keeps the group by id", () => {
    expect(pickGroup(groups, "C", [], null)?.id).toBe("C");
  });

  it("finds the same chain after its id changed", () => {
    // Was "D" (members D, E); a new node "C" joined and became the smallest id.
    expect(pickGroup(groups, "D", ["D", "E"], null)?.id).toBe("C");
  });

  it("falls back to the selected node's group, then the first", () => {
    expect(pickGroup(groups, "gone", [], "B")?.id).toBe("A");
    expect(pickGroup(groups, "gone", ["zzz"], null)?.id).toBe("A");
    expect(pickGroup([], "gone", [], null)).toBeNull();
  });
});
