/**
 * Ingestion checkpoints (§8.4, FR-10).
 *
 * One row per (workspace, source tool, resource) recording the last event
 * id that was processed for it. This is what makes `loadFreshness` honest:
 * without any row the state is UNKNOWN — nobody can claim freshness that was
 * never observed — and a row whose `source_stale` is set flips affected
 * criteria to SOURCE_STALE in the verdict gate.
 *
 * The watermark is written from the webhook, poll and reconcile paths with the
 * service-role client, after the event has been fully processed (never before:
 * a checkpoint is a promise that everything up to it was applied). A failed
 * poll or reconcile flags the row stale without moving the watermark (FR-16);
 * the next success clears the flag.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { IntegrationProvider } from "./types";

export type CheckpointResource =
  | { provider: "github"; repositoryFullName: string }
  | { provider: "jira"; projectKey: string }
  | { provider: "figma"; fileKey: string };

/** Jira "UNI-42" → project key "UNI". */
export function projectKeyOf(ticketKey: string): string {
  return ticketKey.split("-")[0] ?? ticketKey;
}

const STALE_REASON_LIMIT = 500;
const CONFLICT = "workspace_id,source_tool,resource_id";

function resourceIdOf(resource: CheckpointResource): string {
  return resource.provider === "github"
    ? resource.repositoryFullName
    : resource.provider === "jira"
      ? resource.projectKey
      : resource.fileKey;
}

export async function recordCheckpoint(
  db: SupabaseClient,
  input: {
    workspaceId: string;
    provider: IntegrationProvider;
    resource: CheckpointResource;
    eventId: string;
    eventTime: string;
  },
): Promise<void> {
  const resourceId = resourceIdOf(input.resource);
  if (!resourceId) return;

  const { error } = await db.from("checkpoints").upsert(
    {
      workspace_id: input.workspaceId,
      source_tool: input.provider,
      resource_id: resourceId,
      last_event_id: input.eventId,
      last_state_at: input.eventTime,
      last_success_at: new Date().toISOString(),
      source_stale: false,
      stale_reason: null,
      stale_since: null,
    },
    { onConflict: CONFLICT },
  );
  if (error) throw new Error(`Could not record checkpoint: ${error.message}`);
}

interface ResourceRef {
  workspaceId: string;
  provider: IntegrationProvider;
  resource: CheckpointResource;
}

/**
 * Ingestion of a resource failed: flag it stale (FR-16). Only the three stale
 * columns are written, so the watermark of the last success survives. A first
 * failure creates the row with no watermark, because nothing was ingested.
 */
export async function markSourceStale(db: SupabaseClient, input: ResourceRef & { reason: string }): Promise<void> {
  const resourceId = resourceIdOf(input.resource);
  if (!resourceId) return;

  const stale = {
    source_stale: true,
    stale_reason: input.reason.slice(0, STALE_REASON_LIMIT),
    stale_since: new Date().toISOString(),
  };
  const update = () =>
    db.from("checkpoints").update(stale)
      .eq("workspace_id", input.workspaceId).eq("source_tool", input.provider).eq("resource_id", resourceId)
      .select("workspace_id");

  const updated = await update();
  if (updated.error) throw new Error(`Could not mark the source stale: ${updated.error.message}`);
  if ((updated.data ?? []).length > 0) return;

  const inserted = await db.from("checkpoints")
    .insert({ workspace_id: input.workspaceId, source_tool: input.provider, resource_id: resourceId, ...stale });
  if (!inserted.error) return;
  if (inserted.error.code !== "23505") throw new Error(`Could not mark the source stale: ${inserted.error.message}`);
  // Another writer created the row between the two statements.
  const again = await update();
  if (again.error) throw new Error(`Could not mark the source stale: ${again.error.message}`);
}

/**
 * A pass over a resource succeeded: clear its stale flag, if set. A success
 * with nothing new records no checkpoint, so without this the flag would stay.
 * Never creates a row and never moves the watermark.
 */
export async function clearSourceStale(db: SupabaseClient, input: ResourceRef): Promise<void> {
  const resourceId = resourceIdOf(input.resource);
  if (!resourceId) return;
  const { error } = await db.from("checkpoints")
    .update({ source_stale: false, stale_reason: null, stale_since: null, last_success_at: new Date().toISOString() })
    .eq("workspace_id", input.workspaceId).eq("source_tool", input.provider).eq("resource_id", resourceId)
    .eq("source_stale", true);
  if (error) throw new Error(`Could not clear the stale flag: ${error.message}`);
}

/** Staleness bookkeeping must never replace the outcome of the pass that called it. */
async function bookkeeping(what: string, input: ResourceRef, write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (error) {
    console.error(JSON.stringify({
      message: `could not ${what}`,
      workspaceId: input.workspaceId,
      provider: input.provider,
      resourceId: resourceIdOf(input.resource),
      error: error instanceof Error ? error.message : String(error),
    }));
  }
}

/** `markSourceStale` for a catch block: logs and swallows its own failure. */
export function tryMarkSourceStale(db: SupabaseClient, input: ResourceRef & { reason: string }): Promise<void> {
  return bookkeeping("mark the source stale", input, () => markSourceStale(db, input));
}

/** `clearSourceStale` for a success path: logs and swallows its own failure, leaving the flag set. */
export function tryClearSourceStale(db: SupabaseClient, input: ResourceRef): Promise<void> {
  return bookkeeping("clear the stale flag", input, () => clearSourceStale(db, input));
}
