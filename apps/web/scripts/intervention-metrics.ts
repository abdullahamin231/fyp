/**
 * NFR-06: print the intervention and prompt metrics for every workspace, or one.
 *   npm run metrics [-- --workspace <slug>]
 * Read-only. Needs the same environment as the poll loop.
 */
import { existsSync, readFileSync } from "node:fs";
import { workspaceInterventionMetrics } from "../src/lib/data/intervention-metrics.js";
import { admin } from "../src/lib/supabase/admin.js";

for (const name of [".env.local", ".env"]) {
  if (!existsSync(new URL(`../${name}`, import.meta.url))) continue;
  for (const line of readFileSync(new URL(`../${name}`, import.meta.url), "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  break;
}

async function main(): Promise<void> {
  const slug = process.argv.includes("--workspace") ? process.argv[process.argv.indexOf("--workspace") + 1] : undefined;
  const db = admin();
  let query = db.from("workspaces").select("id, slug");
  if (slug) query = query.eq("slug", slug);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  for (const ws of (data ?? []) as { id: string; slug: string }[]) {
    console.log(JSON.stringify({ workspace: ws.slug, ...(await workspaceInterventionMetrics(db, ws.id)) }, null, 2));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
