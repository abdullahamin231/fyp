import { describe, expect, it } from "vitest";
import { createClient } from "./client";

describe("browser Supabase client during server rendering", () => {
  it("can be requested without any settings, so a build needs none", () => {
    expect(() => createClient()).not.toThrow();
  });

  it("fails loudly if anything tries to use it on the server", () => {
    expect(() => createClient().auth).toThrow(/during server rendering/);
  });
});
