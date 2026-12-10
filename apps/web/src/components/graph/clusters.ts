import type { Point } from "./geometry";
import { columnOf } from "./layout";
import type { ExplorerEdge, ExplorerNode } from "@/lib/domain/graph";
import type { GraphNodeKind, LinkEligibility } from "@/lib/types";

/**
 * Grouping for the relationship explorer: nodes that are linked to each other
 * are drawn together, one framed group per connected component, instead of in
 * one column per node type across the whole canvas.
 *
 * Pure functions, no React: the explorer calls them in `useMemo`.
 */

/** Weakest first is last: a chain is only as decisive as its weakest link. */
const ELIGIBILITY_ORDER: LinkEligibility[] = ["confirmed", "system-confirmed", "inferred", "unconfirmed"];

function weaker(a: ExplorerEdge, b: ExplorerEdge): ExplorerEdge {
  return ELIGIBILITY_ORDER.indexOf(a.eligibility) >= ELIGIBILITY_ORDER.indexOf(b.eligibility) ? a : b;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function shortLabel(node: ExplorerNode): string {
  return node.label.split(" · ").slice(1).join(" · ") || node.label;
}

/**
 * Drop the nodes of the hidden kinds (code symbols by default) and keep what
 * they connected: two visible nodes that were linked only through a hidden one
 * get one display edge between them, carrying the weaker of the two links'
 * eligibility (so a bridge never looks more decisive than the path it stands
 * for) and the hidden nodes' names in `via`.
 */
export function hideKinds(
  nodes: ExplorerNode[],
  edges: ExplorerEdge[],
  hidden: ReadonlySet<GraphNodeKind> = new Set(["code"]),
): { nodes: ExplorerNode[]; edges: ExplorerEdge[] } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const isHidden = (id: string) => {
    const node = byId.get(id);
    return node ? hidden.has(node.kind) : false;
  };
  const keptNodes = nodes.filter((node) => !hidden.has(node.kind));
  const keptEdges = edges.filter((edge) => !isHidden(edge.from) && !isHidden(edge.to));
  const linked = new Set(keptEdges.map((edge) => pairKey(edge.from, edge.to)));

  // Every hidden node's visible neighbours, with the edge that reaches each.
  const touching = new Map<string, { other: string; edge: ExplorerEdge }[]>();
  for (const edge of edges) {
    const fromHidden = isHidden(edge.from);
    const toHidden = isHidden(edge.to);
    if (fromHidden === toHidden) continue;
    const hiddenId = fromHidden ? edge.from : edge.to;
    const other = fromHidden ? edge.to : edge.from;
    touching.set(hiddenId, [...(touching.get(hiddenId) ?? []), { other, edge }]);
  }

  const bridges = new Map<string, ExplorerEdge>();
  for (const [hiddenId, ends] of touching) {
    const via = shortLabel(byId.get(hiddenId)!);
    for (let i = 0; i < ends.length; i += 1) {
      for (let j = i + 1; j < ends.length; j += 1) {
        const a = ends[i]!;
        const b = ends[j]!;
        if (a.other === b.other) continue;
        const key = pairKey(a.other, b.other);
        if (linked.has(key)) continue;
        const existing = bridges.get(key);
        if (existing) {
          if (!existing.via!.includes(via)) existing.via!.push(via);
          continue;
        }
        const weak = weaker(a.edge, b.edge);
        const kindA = byId.get(a.other)?.kind;
        const kindB = byId.get(b.other)?.kind;
        const [from, to] = columnOf(byId.get(a.other)!) <= columnOf(byId.get(b.other)!) ? [a.other, b.other] : [b.other, a.other];
        bridges.set(key, {
          from,
          to,
          label: kindA === "test" || kindB === "test" ? "VERIFIES" : "REFERENCES",
          eligible: weak.eligible,
          eligibility: weak.eligibility,
          confidence: Math.min(a.edge.confidence, b.edge.confidence),
          provenance: weak.provenance,
          via: [via],
        });
      }
    }
  }
  return { nodes: keptNodes, edges: [...keptEdges, ...bridges.values()] };
}

export interface NodeGroup {
  /** Stable id: the smallest node id in the group. */
  id: string;
  /** What the group is about: its tickets, else its pull requests, else its first node. */
  title: string;
  /** Workspace lane of the group's nodes (they never span workspaces). */
  subtitle: string;
  nodeIds: string[];
  edgeCount: number;
  conflicts: number;
  /** True for the bucket of nodes with no links at all. */
  unlinked: boolean;
}

/** One group per connected component; nodes with no links share one "Unlinked" group. */
export function connectedGroups(nodes: ExplorerNode[], edges: ExplorerEdge[]): NodeGroup[] {
  const parent = new Map(nodes.map((node) => [node.id, node.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let current = id;
    while (parent.get(current) !== root) {
      const next = parent.get(current)!;
      parent.set(current, root);
      current = next;
    }
    return root;
  };
  const degree = new Map<string, number>();
  for (const edge of edges) {
    if (!parent.has(edge.from) || !parent.has(edge.to)) continue;
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
    const a = find(edge.from);
    const b = find(edge.to);
    if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const members = new Map<string, ExplorerNode[]>();
  const loners: ExplorerNode[] = [];
  for (const node of nodes) {
    if (!degree.get(node.id)) {
      loners.push(node);
      continue;
    }
    const root = find(node.id);
    members.set(root, [...(members.get(root) ?? []), node]);
  }

  const groupEdges = new Map<string, number>();
  for (const edge of edges) {
    if (!byId.has(edge.from) || !byId.has(edge.to)) continue;
    const root = find(edge.from);
    groupEdges.set(root, (groupEdges.get(root) ?? 0) + 1);
  }

  const titleOf = (list: ExplorerNode[]): string => {
    const pick = (test: (node: ExplorerNode) => boolean) =>
      list.filter(test).map(shortLabel).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const tickets = pick((node) => node.kind === "requirement" && node.kindLabel !== "Criterion");
    if (tickets.length) return tickets.length > 2 ? `${tickets.slice(0, 2).join(", ")} +${tickets.length - 2}` : tickets.join(", ");
    const prs = pick((node) => node.kind === "pr" && node.kindLabel !== "Commit");
    if (prs.length) return prs.length > 2 ? `${prs.slice(0, 2).join(", ")} +${prs.length - 2}` : prs.join(", ");
    return shortLabel(list[0]!);
  };

  const groups: NodeGroup[] = [...members.entries()].map(([root, list]) => ({
    id: root,
    title: titleOf(list),
    subtitle: list[0]!.subtitle,
    nodeIds: list.map((node) => node.id),
    edgeCount: groupEdges.get(root) ?? 0,
    conflicts: list.filter((node) => node.findingId).length,
    unlinked: false,
  }));
  groups.sort(
    (a, b) =>
      b.conflicts - a.conflicts ||
      b.nodeIds.length - a.nodeIds.length ||
      a.title.localeCompare(b.title, undefined, { numeric: true }),
  );
  if (loners.length) {
    groups.push({
      id: "unlinked",
      title: "Unlinked",
      subtitle: "",
      nodeIds: loners.map((node) => node.id),
      edgeCount: 0,
      conflicts: loners.filter((node) => node.findingId).length,
      unlinked: true,
    });
  }
  return groups;
}

export interface GroupFrame {
  id: string;
  title: string;
  subtitle: string;
  count: number;
  conflicts: number;
  unlinked: boolean;
  /** Centre of the frame, like node positions. */
  x: number;
  y: number;
  width: number;
  height: number;
}

const CARD_W = 224;
const CARD_H = 52;
const COLUMN_GAP = 270;
const ROW_GAP = 80;
const PAD_X = 36;
const PAD_TOP = 64;
const PAD_BOTTOM = 32;
const GROUP_GAP = 72;
/** Groups are packed into rows no wider than this before wrapping. */
const SHELF_WIDTH = 2600;
const UNLINKED_PER_ROW = 5;

/**
 * Lay one group out on its own: the evidence chain left to right (ticket,
 * criteria, design, pull request, commits, tests, findings), each column
 * ordered by its neighbours so links stay short.
 */
function placeGroup(list: ExplorerNode[], edges: ExplorerEdge[], unlinked: boolean): { local: Map<string, Point>; width: number; height: number } {
  const local = new Map<string, Point>();
  if (unlinked) {
    const sorted = [...list].sort((a, b) => columnOf(a) - columnOf(b) || a.label.localeCompare(b.label, undefined, { numeric: true }));
    sorted.forEach((node, index) => {
      local.set(node.id, { x: (index % UNLINKED_PER_ROW) * COLUMN_GAP, y: Math.floor(index / UNLINKED_PER_ROW) * ROW_GAP });
    });
    const cols = Math.min(UNLINKED_PER_ROW, sorted.length);
    const rows = Math.ceil(sorted.length / UNLINKED_PER_ROW);
    return { local, width: (cols - 1) * COLUMN_GAP + CARD_W, height: (rows - 1) * ROW_GAP + CARD_H };
  }

  const ids = new Set(list.map((node) => node.id));
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue;
    adjacency.set(edge.from, [...(adjacency.get(edge.from) ?? []), edge.to]);
    adjacency.set(edge.to, [...(adjacency.get(edge.to) ?? []), edge.from]);
  }
  const used = [...new Set(list.map(columnOf))].sort((a, b) => a - b);
  const columns = used.map((column) =>
    list.filter((node) => columnOf(node) === column).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
  );
  const rank = new Map<string, number>();
  const reindex = () => columns.forEach((column) => column.forEach((node, index) => rank.set(node.id, index)));
  reindex();
  for (let sweep = 0; sweep < 6; sweep += 1) {
    const order = sweep % 2 === 0 ? columns : [...columns].reverse();
    for (const column of order) {
      const key = new Map<string, number>();
      for (const node of column) {
        const ranks = (adjacency.get(node.id) ?? []).map((id) => rank.get(id)).filter((v): v is number => v !== undefined);
        key.set(node.id, ranks.length ? ranks.reduce((sum, v) => sum + v, 0) / ranks.length : rank.get(node.id)!);
      }
      column.sort((a, b) => key.get(a.id)! - key.get(b.id)! || a.label.localeCompare(b.label));
      column.forEach((node, index) => rank.set(node.id, index));
    }
  }
  const tallest = Math.max(1, ...columns.map((column) => column.length));
  columns.forEach((column, columnIndex) => {
    const offset = ((tallest - column.length) * ROW_GAP) / 2;
    column.forEach((node, row) => local.set(node.id, { x: columnIndex * COLUMN_GAP, y: offset + row * ROW_GAP }));
  });
  return { local, width: (columns.length - 1) * COLUMN_GAP + CARD_W, height: (tallest - 1) * ROW_GAP + CARD_H };
}

/**
 * Positions for every node (centres) and a frame per group. Groups are packed
 * left to right into shelves, biggest and most conflicted first, so a linked
 * chain always sits inside one frame and nothing from another chain sits
 * between its nodes.
 */
export function groupedLayout(
  nodes: ExplorerNode[],
  edges: ExplorerEdge[],
  groups: NodeGroup[],
): { positions: Map<string, Point>; frames: GroupFrame[] } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const positions = new Map<string, Point>();
  const frames: GroupFrame[] = [];
  let shelfX = 0;
  let shelfY = 0;
  let shelfHeight = 0;

  for (const group of groups) {
    const list = group.nodeIds.map((id) => byId.get(id)).filter((node): node is ExplorerNode => !!node);
    if (list.length === 0) continue;
    const { local, width, height } = placeGroup(list, edges, group.unlinked);
    const frameW = width + PAD_X * 2;
    const frameH = height + PAD_TOP + PAD_BOTTOM;
    if (shelfX > 0 && shelfX + frameW > SHELF_WIDTH) {
      shelfX = 0;
      shelfY += shelfHeight + GROUP_GAP;
      shelfHeight = 0;
    }
    const left = shelfX;
    const top = shelfY;
    for (const [id, point] of local) {
      positions.set(id, { x: left + PAD_X + CARD_W / 2 + point.x, y: top + PAD_TOP + CARD_H / 2 + point.y });
    }
    frames.push({
      id: group.id,
      title: group.title,
      subtitle: group.subtitle,
      count: list.length,
      conflicts: group.conflicts,
      unlinked: group.unlinked,
      x: left + frameW / 2,
      y: top + frameH / 2,
      width: frameW,
      height: frameH,
    });
    shelfX += frameW + GROUP_GAP;
    shelfHeight = Math.max(shelfHeight, frameH);
  }
  return { positions, frames };
}

/**
 * Finds the group the viewer had open after the data changed. Group ids are
 * the smallest node id in the group, so a new node can change a group's id;
 * when the id is gone, the group sharing the most nodes with the old one is
 * the same chain. Falls back to the selected node's group, then the first.
 */
export function pickGroup(
  groups: NodeGroup[],
  id: string | null,
  previousMembers: readonly string[],
  selectedId: string | null,
): NodeGroup | null {
  const byId = groups.find((group) => group.id === id);
  if (byId) return byId;
  if (previousMembers.length) {
    const members = new Set(previousMembers);
    let best: NodeGroup | null = null;
    let bestOverlap = 0;
    for (const group of groups) {
      const overlap = group.nodeIds.filter((nodeId) => members.has(nodeId)).length;
      if (overlap > bestOverlap) {
        best = group;
        bestOverlap = overlap;
      }
    }
    if (best) return best;
  }
  if (selectedId) {
    const withSelected = groups.find((group) => group.nodeIds.includes(selectedId));
    if (withSelected) return withSelected;
  }
  return groups[0] ?? null;
}
