import { z } from "zod";
export const presetSettings = z.object({
  terms: z.string().min(1).max(200),
  catalog: z.string().min(1).max(500),
  role: z.enum(["Ordering only", "Location admin"]),
  tax: z.enum(["taxable", "exempt"]),
  shippingEdit: z.enum(["yes", ""]),
  requireEvidence: z.boolean(),
  requireReferences: z.boolean(),
});
