import { describe, expect, it } from "vitest";
import { cartPaymentMethodsTransformRun } from "../../extensions/wholesale-payment-customization/src/run.js";
import fixture from "./fixtures/payment-rules.json";

describe("wholesale payment rules", () => {
  it("applies approved tier terms and optional review", () => {
    expect(cartPaymentMethodsTransformRun(fixture).operations).toEqual([
      { paymentTermsSet: { paymentTerms: { net: { dueInDays: 30 } } } },
      { orderReviewAdd: { reason: "Wholesale account review required" } },
    ]);
  });

  it("preserves native settings when identity or configuration is missing", () => {
    expect(cartPaymentMethodsTransformRun({})).toEqual({ operations: [] });
    const input = structuredClone(fixture);
    input.cart.buyerIdentity.purchasingCompany.location.id = "unknown";
    expect(cartPaymentMethodsTransformRun(input)).toEqual({ operations: [] });
  });

  it("rejects unsupported terms and disabled rules", () => {
    const input = structuredClone(fixture);
    input.paymentCustomization.metafield.jsonValue.tiers.standard.netDays = 12;
    expect(cartPaymentMethodsTransformRun(input)).toEqual({ operations: [] });
    input.paymentCustomization.metafield.jsonValue.enabled = false;
    expect(cartPaymentMethodsTransformRun(input)).toEqual({ operations: [] });
  });
});
