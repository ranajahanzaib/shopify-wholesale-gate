# Optional payment rules

The extension in `extensions/wholesale-payment-customization` targets the 2026-07 Payment Customization API. It sets net terms and can request order review for explicitly mapped company locations. Both operations require Shopify Plus, and review applies to B2B purchases. Confirm distribution eligibility and operation availability for the merchant before activation. See [Shopify payment terms](https://shopify.dev/docs/apps/build/checkout/payments/payment-terms).

The app does not enable the function or request payment customization access by default. Native location settings remain in effect when no customization is active or configuration is missing. The merchant must explicitly authorize the additional `write_payment_customizations` scope and reauthorize the app before creating a customization. Keep the feature disabled when eligibility cannot be verified.

Build with `pnpm --dir extensions/wholesale-payment-customization build`. Run the fixture with `pnpm --dir extensions/wholesale-payment-customization exec shopify app function run --input ../../tests/unit/fixtures/payment-rules.json`.

After deploying to an eligible development store, use the Admin GraphQL `paymentCustomizationCreate` mutation with the function handle `wholesale-payment-customization`. Set the `$app` namespace metafield key `wholesale-payment-rules` to type `json` and supply configuration in the following form.

```json
{
  "enabled": true,
  "locations": { "gid://shopify/CompanyLocation/123": "standard" },
  "tiers": { "standard": { "netDays": 30, "orderReview": true } }
}
```

Only include locations whose approval and tier have been verified. Supported days are 7, 15, 30, 45, 60 and 90. This mapping is maintained manually and must be updated or disabled when an account is suspended, revoked or changes tier. Verify the mutation response and test an approved and an unmapped checkout before enabling production traffic. Disable the customization using `paymentCustomizationUpdate` to restore native behavior. Live activation and distribution eligibility remain unverified.
