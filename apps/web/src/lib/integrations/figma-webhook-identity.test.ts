import { describe, expect, it } from "vitest";
import { figmaAdapter, withoutWebhookSecret } from "./adapters";

const delivery = (over: Record<string, unknown> = {}) => ({
  event_type: "FILE_VERSION_UPDATE",
  webhook_id: "22",
  file_key: "FILE",
  version_id: "100",
  timestamp: "2026-12-05T10:00:00Z",
  passcode: "shared-secret",
  ...over,
});
const normalise = (body: Record<string, unknown>) =>
  figmaAdapter.normalise(body, new Date("2026-12-05T10:00:05Z"), new Headers())[0];

describe("Figma webhook delivery identity (U-005)", () => {
  it("tells apart two deliveries from one subscription", () => {
    const first = normalise(delivery());
    const second = normalise(delivery({ version_id: "101", timestamp: "2026-12-05T11:00:00Z" }));
    expect(first.vendorDeliveryId).not.toBe(second.vendorDeliveryId);
  });

  it("gives a redelivery the same identity", () => {
    expect(normalise(delivery()).vendorDeliveryId).toBe(normalise(delivery()).vendorDeliveryId);
  });
});

describe("Figma webhook passcode (U-006)", () => {
  it("is absent from the normalised event", () => {
    expect(JSON.stringify(normalise(delivery()))).not.toContain("shared-secret");
  });

  it("is removed from a body before it is stored, without changing the original", () => {
    const body = delivery();
    expect(withoutWebhookSecret(body)).not.toHaveProperty("passcode");
    expect(body.passcode).toBe("shared-secret");
  });
});
