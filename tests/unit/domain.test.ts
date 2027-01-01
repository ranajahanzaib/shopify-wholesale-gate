import { describe, it, expect } from "vitest";
import {
  applicationSchema,
  tokenHash,
  randomToken,
} from "../../app/services/workflow.server";
import { catalogCapacity } from "../../app/services/provision.server";
const valid = {
  business: "Cedar Supply",
  country: "US",
  firstName: "Morgan",
  lastName: "Lee",
  email: "morgan@example.test",
  address: "100 Market Street",
  consent: true,
};
describe("application validation", () => {
  it("accepts consented applications", () =>
    expect(applicationSchema.safeParse(valid).success).toBe(true));
  it("rejects missing consent and invalid email", () => {
    expect(
      applicationSchema.safeParse({ ...valid, consent: false }).success,
    ).toBe(false);
    expect(
      applicationSchema.safeParse({ ...valid, email: "invalid" }).success,
    ).toBe(false);
  });
  it("uses unpredictable tokens with stable digests", () => {
    const a = randomToken(),
      b = randomToken();
    expect(a).not.toBe(b);
    expect(tokenHash(a)).toBe(tokenHash(a));
    expect(tokenHash(a)).not.toBe(a);
  });
});
describe("catalog assignment capacity", () => {
  it("counts each active catalog and market pair", () => {
    const pairs = Array.from({ length: 2 }, () => ({
      catalogActive: true,
      marketActive: true,
    }));
    expect(
      catalogCapacity(
        [...pairs, { catalogActive: false, marketActive: true }],
        false,
      ),
    ).toBe(1);
  });
  it("never returns negative capacity", () =>
    expect(
      catalogCapacity(
        Array(4).fill({ catalogActive: true, marketActive: true }),
        false,
      ),
    ).toBe(0));
  it("does not apply the market limit to Plus", () =>
    expect(catalogCapacity([], true)).toBe(Infinity));
});
