import { z } from "zod";
export const policySchema = z.object({
  collectBusinessDetails: z.boolean().default(true),
  collectContactDetails: z.boolean().default(true),
  collectPurchasingDetails: z.boolean().default(true),
  collectCertificateDetails: z.boolean().default(true),
  requireTax: z.boolean().default(false),
  requireReferences: z.boolean().default(false),
  consentText: z
    .string()
    .min(1)
    .max(1000)
    .default("I consent to the processing of this application for review."),
  privacyNotice: z
    .string()
    .max(2000)
    .default("Your information is used to assess your wholesale application."),
});
export { optionalFieldGroups } from "./form-fields";
export function formPolicy(settings: unknown) {
  const p = z
    .object({ formPolicy: policySchema.optional() })
    .safeParse(settings);
  return policySchema.parse(p.success ? p.data.formPolicy || {} : {});
}
