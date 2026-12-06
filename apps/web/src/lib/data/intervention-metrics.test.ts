import { describe, expect, it } from "vitest";
import { summarise } from "./intervention-metrics";

describe("NFR-06 summary", () => {
  it("reports interventions per 100 events and prompts per finding by role", () => {
    const m = summarise({ events: 50, findings: 4, promptRoles: ["pm", "developer", "developer", "developer"], unroutable: 1, interventions: 3 });
    expect(m.interventionsPer100Events).toBe(6);
    expect(m.prompts).toEqual({ pm: 1, developer: 3 });
    expect(m.promptsPerFinding).toEqual({ pm: 0.25, developer: 0.75 });
    expect(m.manualBaselinePer100Events).toBe(100);
  });
  it("reports nothing rather than dividing by zero", () => {
    const m = summarise({ events: 0, findings: 0, promptRoles: [], unroutable: 0, interventions: 0 });
    expect(m.interventionsPer100Events).toBeNull();
    expect(m.promptsPerFinding).toBeNull();
  });
});
