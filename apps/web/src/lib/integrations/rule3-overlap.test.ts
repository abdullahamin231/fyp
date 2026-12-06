import { describe, expect, it } from "vitest";
import { classifyFile, overlapRatio } from "./rule3-overlap";

describe("Rule 3 scope maths", () => {
  it("classifies vendor, generated and source files", () => {
    expect(classifyFile("node_modules/x/index.js")).toBe("vendor");
    expect(classifyFile("package-lock.json")).toBe("generated");
    expect(classifyFile("apps/web/dist/app.js")).toBe("generated");
    expect(classifyFile("src/cart/cart.ts")).toBe("source");
  });
  it("measures overlap against the smaller change", () => {
    expect(overlapRatio(new Set(["a", "b"]), new Set(["a", "b", "c", "d"]))).toBe(1);
    expect(overlapRatio(new Set(["a", "b"]), new Set(["b", "c"]))).toBe(0.5);
    expect(overlapRatio(new Set(["a"]), new Set(["b"]))).toBe(0);
  });
  it("is zero when either change has no files", () => {
    expect(overlapRatio(new Set(), new Set(["a"]))).toBe(0);
    expect(overlapRatio(new Set(), new Set())).toBe(0);
  });
});
