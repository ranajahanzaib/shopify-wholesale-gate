import { z } from "zod";
export const templateKinds = [
  "verify-email",
  "decision-email",
  "account-ready",
] as const;
export const templateSchema = z.object({
  subject: z.string().min(1).max(160),
  text: z.string().min(1).max(5000),
  html: z.string().max(10000),
});
export const defaults: Record<
  (typeof templateKinds)[number],
  z.infer<typeof templateSchema>
> = {
  "verify-email": {
    subject: "Verify your trade application",
    text: "Confirm your email: {{verificationUrl}}",
    html: "",
  },
  "decision-email": {
    subject: "Wholesale application update",
    text: "Your application status: {{outcome}}",
    html: "",
  },
  "account-ready": {
    subject: "Your wholesale account is ready",
    text: "Your wholesale account has been verified and activated.",
    html: "",
  },
};
const allowed = new Set([
  "verificationUrl",
  "responseUrl",
  "outcome",
  "reference",
]);
export function validTemplate(s: string) {
  return [...s.matchAll(/{{\s*([^{}]+?)\s*}}/g)].every((m) =>
    allowed.has(m[1]),
  );
}
function escape(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] || c,
  );
}
export function renderTemplate(
  s: string,
  values: Record<string, string>,
  html = false,
) {
  return s.replace(/{{\s*([^{}]+?)\s*}}/g, (_, k: string) =>
    html ? escape(values[k] || "") : values[k] || "",
  );
}
export function templates(settings: unknown) {
  const parsed = z
    .object({ templates: z.record(z.string(), templateSchema).optional() })
    .safeParse(settings);
  return { ...defaults, ...(parsed.success ? parsed.data.templates : {}) };
}
