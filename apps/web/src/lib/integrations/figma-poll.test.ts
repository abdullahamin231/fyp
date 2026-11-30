import { afterEach, describe, expect, it, vi } from "vitest";
import { loadFreshness } from "../../../../worker/src/graph/nodes";
import { fakeSupabase, type FakeSupabase } from "@/test/fake-supabase";

let fake: FakeSupabase;
vi.mock("@/lib/supabase/admin", () => ({ admin: () => fake.client }));
vi.mock("./tokens", () => ({
  ReconnectRequired: class ReconnectRequired extends Error {},
  getProviderToken: async () => ({ accessToken: "test-token" }),
}));

const { pollFigmaWorkspace } = await import("./figma-poll");

const WS = "ws-1";
const KEY = "abcdefghij1234";
const WATERMARK = { last_event_id: "e-old", last_state_at: "2026-11-01T00:00:00Z", last_success_at: "2026-11-01T00:00:01Z" };

function setup() {
  fake = fakeSupabase({
    tables: {
      figma_watched_files: [{ id: "w1", workspace_id: WS, file_key: KEY, last_seen_version_id: "v1" }],
      nodes: [],
      edges: [],
      checkpoints: [{ workspace_id: WS, source_tool: "figma", resource_id: KEY, source_stale: false, ...WATERMARK }],
    },
  });
}

/** Figma with `v1` already seen and nothing newer, or `v2` newer and `/files` answering as `served`. */
function figma(options: { newer?: boolean; served?: string; fail?: boolean }) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url);
    if (options.fail) return new Response(JSON.stringify({ message: "x".repeat(600) }), { status: 503 });
    if (url.endsWith("/versions")) {
      const versions = [{ id: "v1", created_at: "2026-11-01T00:00:00Z" }];
      if (options.newer) versions.unshift({ id: "v2", created_at: "2026-11-02T00:00:00Z" });
      return new Response(JSON.stringify({ versions }));
    }
    return new Response(JSON.stringify({
      name: "Shop",
      ...(options.served ? { version: options.served } : {}),
      document: { children: [{ name: "Page", children: [{ id: "1:2", type: "FRAME", name: "Cart" }] }] },
    }));
  });
  return urls;
}

afterEach(() => vi.unstubAllGlobals());

describe("Figma version binding", () => {
  it("requests the version it labels the design nodes with", async () => {
    setup();
    const urls = figma({ newer: true, served: "v2" });
    expect((await pollFigmaWorkspace(WS))[0]).toMatchObject({ status: "ingested", newestVersionId: "v2" });
    expect(urls.filter((url) => url.includes("depth=3"))).toEqual([`https://api.figma.com/v1/files/${KEY}?depth=3&version=v2`]);
    expect(fake.tables.nodes.every((node) => node.version === "v2")).toBe(true);
  });

  it("writes no design node when Figma serves a different version", async () => {
    setup();
    figma({ newer: true, served: "v3" });
    const [result] = await pollFigmaWorkspace(WS);
    expect(result).toMatchObject({ status: "error", error: "Figma returned version v3 when version v2 was requested" });
    expect(fake.tables.nodes).toEqual([]);
    expect(fake.tables.figma_watched_files[0]).toMatchObject({ last_seen_version_id: "v1" });
    expect(fake.tables.checkpoints[0]).toMatchObject({ source_stale: true, ...WATERMARK });
  });

  it("accepts a response that names no version", async () => {
    setup();
    figma({ newer: true });
    expect((await pollFigmaWorkspace(WS))[0]).toMatchObject({ status: "ingested" });
  });
});

describe("Figma source staleness (FR-16)", () => {
  it("flags a failed poll stale, keeps the watermark, and the next successful poll clears it", async () => {
    setup();
    figma({ fail: true });
    expect((await pollFigmaWorkspace(WS))[0]).toMatchObject({ status: "error" });
    const row = fake.tables.checkpoints[0]!;
    expect(row).toMatchObject({ source_stale: true, stale_since: expect.any(String), ...WATERMARK });
    expect(row.stale_reason).toHaveLength(500);
    expect(await loadFreshness(fake.client as never, WS)).toBe("STALE");

    figma({}); // up to date: nothing new, so no checkpoint is recorded
    expect((await pollFigmaWorkspace(WS))[0]).toMatchObject({ status: "up_to_date" });
    expect(row).toMatchObject({ source_stale: false, stale_reason: null, stale_since: null, last_event_id: "e-old", last_state_at: WATERMARK.last_state_at });
    expect(await loadFreshness(fake.client as never, WS)).toBe("CURRENT");
  });

  it("creates a row with no watermark when the first ever poll fails", async () => {
    setup();
    fake.tables.checkpoints.length = 0;
    figma({ fail: true });
    await pollFigmaWorkspace(WS);
    expect(fake.tables.checkpoints).toEqual([expect.objectContaining({ resource_id: KEY, source_stale: true })]);
    expect(fake.tables.checkpoints[0]!.last_event_id).toBeUndefined();
  });
});
