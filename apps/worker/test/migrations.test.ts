import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/migrations");
const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
const version = (f: string) => f.slice(0, f.indexOf("_"));

async function supabaseLikeDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
    create role anon; create role authenticated; create role service_role;
  `);
  return db;
}

describe("supabase migrations", () => {
  it("have unique version prefixes", () => {
    const seen = new Map<string, string>();
    for (const f of files) {
      const v = version(f);
      expect(seen.get(v), `${f} reuses version ${v}`).toBeUndefined();
      seen.set(v, f);
    }
  });

  it("apply in order on a fresh database", async () => {
    const db = await supabaseLikeDb();
    for (const f of files) {
      await db.exec(readFileSync(join(MIGRATIONS, f), "utf8")).catch((e: Error) => {
        throw new Error(`${f}: ${e.message}`);
      });
    }
    const { rows } = await db.query<{ policyname: string }>(
      "select policyname from pg_policies where tablename = 'figma_watched_files'",
    );
    expect(rows.map((r) => r.policyname)).toEqual(["figma_watched_files_select_member"]);
    const actions = await db.query<{ v: string }>("select unnest(enum_range(null::public.audit_action))::text as v");
    expect(actions.rows.map((r) => r.v)).toEqual(
      expect.arrayContaining(["artefact_watched", "artefact_unwatched", "person_role_changed", "person_identity_merged"]),
    );

    // 00045: one live row per finding, recipient and channel. Foreign keys are
    // off so the rows need no findings or nodes behind them.
    await db.exec("set session_replication_role = replica");
    const queue = (suffix = "") => db.query(
      `insert into public.notifications (finding_id, recipient_id, channel)
       values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'in_app') ${suffix}`,
    );
    await queue();
    await expect(queue()).rejects.toMatchObject({ code: "23505" });
    // Why routing does not upsert: without the predicate, ON CONFLICT cannot use a partial index.
    await expect(queue("on conflict (finding_id, recipient_id, channel) do nothing")).rejects.toMatchObject({ code: "42P10" });
    await db.exec("update public.notifications set delivery_status = 'delivered'");
    await expect(queue()).resolves.toBeDefined();
  }, 60_000);
});
