/**
 * FR-29 configuration loop: derive a proposed workflow state map and default
 * grace period from observed project history for PM approval.
 *
 * Pure and non-mutating: proposals are returned to the caller and persisted
 * only after explicit PM approval.
 */

export interface WorkflowStateMap {
  acceptableAfterMerge: string[];
}

export interface ObservedWorkflowPair {
  prStatus: string | null;
  prMergedAt: string | null;
  ticketStatus: string | null;
  ticketStatusCategory: string | null;
  ticketUpdatedAt: string | null;
}

export interface WorkflowConfigProposal {
  workflowStateMap: WorkflowStateMap;
  defaultGracePeriodHours: number;
  observedPairs: number;
  observedMergeToDoneDelaysHours: number[];
  rationale: string;
}

const DEFAULT_GRACE_HOURS = 4;
const MIN_GRACE_HOURS = 1;
const MAX_GRACE_HOURS = 72;

/** Normalize a raw `workflow_state_map` jsonb column into a safe `WorkflowStateMap`. */
export function parseWorkflowStateMap(raw: unknown): WorkflowStateMap {
  if (!raw || typeof raw !== "object") return { acceptableAfterMerge: [] };
  const list = (raw as { acceptableAfterMerge?: unknown }).acceptableAfterMerge;
  if (!Array.isArray(list)) return { acceptableAfterMerge: [] };
  const cleaned = list
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return { acceptableAfterMerge: [...new Set(cleaned)] };
}

/** Case-insensitive check for whether a ticket status is acceptable after PR merge. */
export function isAcceptableAfterMerge(ticketStatus: string | null | undefined, map: WorkflowStateMap): boolean {
  if (!ticketStatus) return false;
  const normalized = ticketStatus.trim().toLowerCase();
  if (!normalized) return false;
  return map.acceptableAfterMerge.some((state) => state.trim().toLowerCase() === normalized);
}

/**
 * Derive a proposed `WorkflowStateMap` and `defaultGracePeriodHours` from
 * observed PR–ticket history.
 *
 * - `acceptableAfterMerge`: distinct non-done ticket statuses observed on
 *   tickets linked to merged pull requests.
 * - `defaultGracePeriodHours`: 75th percentile of observed merge-to-done
 *   delays (rounded up, clamped to [1, 72] hours), defaulting to 4 hours
 *   when no completed transitions are present.
 */
export function proposeWorkflowConfig(history: ObservedWorkflowPair[]): WorkflowConfigProposal {
  const seenStates = new Map<string, string>();
  const delays: number[] = [];

  for (const pair of history) {
    if (pair.prStatus !== "merged") continue;

    const status = pair.ticketStatus?.trim();
    const category = pair.ticketStatusCategory?.trim().toLowerCase();

    if (status && category !== "done" && status.toLowerCase() !== "unknown") {
      const key = status.toLowerCase();
      if (!seenStates.has(key)) seenStates.set(key, status);
    }

    if (category === "done" && pair.prMergedAt && pair.ticketUpdatedAt) {
      const mergedMs = Date.parse(pair.prMergedAt);
      const updatedMs = Date.parse(pair.ticketUpdatedAt);
      if (Number.isFinite(mergedMs) && Number.isFinite(updatedMs) && updatedMs >= mergedMs) {
        delays.push((updatedMs - mergedMs) / 3_600_000);
      }
    }
  }

  const acceptableAfterMerge = [...seenStates.values()].sort((a, b) => a.localeCompare(b));

  let defaultGracePeriodHours = DEFAULT_GRACE_HOURS;
  if (delays.length > 0) {
    const sorted = [...delays].sort((a, b) => a - b);
    const p75Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.75) - 1);
    const rawHours = Math.ceil(sorted[p75Index]);
    defaultGracePeriodHours = Math.max(MIN_GRACE_HOURS, Math.min(MAX_GRACE_HOURS, rawHours));
  }

  const rationale =
    delays.length > 0
      ? `Derived from ${history.length} linked pair(s): ${delays.length} merge-to-done transition(s) (p75 = ${defaultGracePeriodHours}h) and ${acceptableAfterMerge.length} post-merge non-done state(s).`
      : `Derived from ${history.length} linked pair(s): no completed merge-to-done transitions observed, using default ${DEFAULT_GRACE_HOURS}h grace period and ${acceptableAfterMerge.length} post-merge non-done state(s).`;

  return {
    workflowStateMap: { acceptableAfterMerge },
    defaultGracePeriodHours,
    observedPairs: history.length,
    observedMergeToDoneDelaysHours: delays,
    rationale,
  };
}
