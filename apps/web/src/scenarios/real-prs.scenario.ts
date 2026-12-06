/**
 * NFR-03 on real pull requests: the open pull requests of the three pilot
 * repositories, as `gh pr list --json number,title,files` saw them, loaded into a
 * workspace each, then both ways of finding overlapping pairs compared.
 * Skipped unless the captures are present.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ago, db, pullRequest, standInVendors, vendor, workspace } from "./harness";

const { compareOverlapModes, overlapPairsAll } = await import("@/lib/integrations/rule3-overlap");

beforeEach(standInVendors);
afterEach(() => vi.unstubAllGlobals());

const dir = resolve(process.cwd(), "../../docs/evidence/2026-12-06-rule3-real-prs");
const repos = ["react-hook-form", "excalidraw", "mantine"].filter((name) => existsSync(`${dir}/${name}.json`));

describe.skipIf(repos.length === 0)("NFR-03 on real open pull requests", () => {
  for (const name of repos) {
    it(`${name}: incremental and full rescan agree`, async () => {
      const prs = JSON.parse(readFileSync(`${dir}/${name}.json`, "utf8")) as { number: number; files: { path: string }[] }[];
      const ws = await workspace();
      for (const pr of prs) {
        vendor.githubFiles.set(pr.number, pr.files.map((f) => f.path));
        await pullRequest(`real-${pr.number}`, { action: "opened", at: ago(2), number: pr.number, title: `change ${pr.number}` }).send(ws.id);
      }
      const result = await compareOverlapModes(db, ws.id);
      const pairs = await overlapPairsAll(db, ws.id);
      console.log(`NFR-03 real ${name}`, JSON.stringify({ pullRequests: prs.length, ...result, largest: Math.max(...pairs.map((p) => p.shared.length), 0) }));
      expect(result.agreement).toBeGreaterThanOrEqual(0.99);
    });
  }
});
