// Configuration is merchant-controlled and contains only approved location IDs.
// Missing or invalid configuration leaves native checkout settings unchanged.
export function cartPaymentMethodsTransformRun(input) {
  const locationId =
    input?.cart?.buyerIdentity?.purchasingCompany?.location?.id;
  const config = input?.paymentCustomization?.metafield?.jsonValue;
  if (!locationId || !config || config.enabled !== true)
    return { operations: [] };
  const tier = config.locations?.[locationId];
  if (typeof tier !== "string" || !Object.hasOwn(config.tiers ?? {}, tier))
    return { operations: [] };
  const rule = config.tiers[tier];
  if (!rule || ![7, 15, 30, 45, 60, 90].includes(rule.netDays))
    return { operations: [] };
  const operations = [
    { paymentTermsSet: { paymentTerms: { net: { dueInDays: rule.netDays } } } },
  ];
  if (rule.orderReview === true)
    operations.push({
      orderReviewAdd: { reason: "Wholesale account review required" },
    });
  return { operations };
}
