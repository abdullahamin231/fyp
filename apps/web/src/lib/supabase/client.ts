import { createBrowserClient } from "@supabase/ssr";

const unavailableOnServer = new Proxy({} as ReturnType<typeof createBrowserClient>, {
  get(_target, property) {
    throw new Error(`The browser Supabase client was used during server rendering (${String(property)})`);
  },
});

/**
 * Supabase client for Client Components (browser).
 *
 * Uses the publishable key only — it is safe to expose because every table is
 * behind RLS (see `supabase/migrations/00004_rls.sql`).
 */
export function createClient(): ReturnType<typeof createBrowserClient> {
  // Client Components are also rendered on the server, including while the build
  // prerenders pages. Nothing may use the browser client there, so none is made
  // and a build needs no Supabase settings.
  if (typeof window === "undefined") return unavailableOnServer;
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
