import { z } from "zod";
import { challengeSiteKey, verifyChallenge } from "./challenge.server";
import { optionalFieldGroups } from "./form-fields";
import { formPolicy } from "./form-policy.server";
import { boundedForm, limit } from "./limits.server";
import { consumeForm, issueForm, publicShop } from "./public.server";
import { removeEvidence, storeEvidence } from "./storage.server";
import { submit } from "./workflow.server";
export async function formLoader(request: Request, demo: boolean) {
  const shop = await publicShop(request, demo);
  await limit(shop.id, "issue", 120);
  return {
    token: await issueForm(shop.id),
    policy: formPolicy(shop.settings),
    challengeSiteKey: challengeSiteKey(),
  };
}
export async function formAction(request: Request, demo: boolean) {
  const shop = await publicShop(request, demo);
  if (Number(request.headers.get("content-length") || 0) > 5500000)
    return { error: "Request too large" };
  await limit(shop.id, "submit", 30);
  const f = await boundedForm(request);
  if (
    f.get("contactFax") ||
    !(await verifyChallenge(f.get("cf-turnstile-response")))
  )
    return { error: "Verification failed. Please try again." };
  const token = String(f.get("token") || "");
  if (!(await consumeForm(shop.id, token)))
    return { error: "Form expired or already submitted. Reload to try again." };
  try {
    const file = f.get("certificate");
    const expiry = String(f.get("certificateExpiry") || "");
    const expiresAt = expiry ? new Date(expiry) : undefined;
    if (expiresAt && Number.isNaN(expiresAt.getTime()))
      return { error: "Invalid expiry date" };
    const data = Object.fromEntries(
      [...f.entries()]
        .filter(
          ([k]) =>
            k !== "token" &&
            k !== "consent" &&
            k !== "certificate" &&
            k !== "contactFax" &&
            k !== "cf-turnstile-response" &&
            k !== "certificateExpiry",
        )
        .filter(([, v]) => String(v).trim() !== "")
        .map(([k, v]) => [k, String(v)]),
    );
    try {
      if (data.additionalLocations) {
        const locations: unknown = JSON.parse(data.additionalLocations);
        Object.assign(data, { additionalLocations: locations });
      }
    } catch {
      return { error: "Invalid locations" };
    }
    const policy = formPolicy(shop.settings);
    for (const [group, fields] of Object.entries(optionalFieldGroups)) {
      if (!policy[group as keyof typeof optionalFieldGroups])
        for (const field of fields) delete data[field];
    }
    if (
      policy.requireTax &&
      (!data.taxNumber || !(file instanceof File) || !file.size)
    )
      return { error: "Tax registration and certificate required." };
    if (
      policy.requireReferences &&
      !data.references &&
      !(data.supplierName && data.supplierContact)
    )
      return { error: "Trade references required." };
    const evidence =
      file instanceof File && file.size
        ? await storeEvidence(file, shop.id)
        : undefined;
    try {
      const app = await submit(
        shop.id,
        { ...data, consent: f.get("consent") === "yes" },
        evidence
          ? { ...evidence, name: (file as File).name.slice(0, 200), expiresAt }
          : undefined,
      );
      return { reference: app.reference };
    } catch (e) {
      if (evidence) await removeEvidence(evidence.objectKey);
      throw e;
    }
  } catch (e) {
    if (e instanceof z.ZodError)
      return {
        error:
          "Check fields: " + e.issues.map((i) => i.path.join(".")).join(", "),
      };
    console.error(
      "Application submission failed",
      e instanceof Error ? e.name : "unknown",
    );
    return {
      error: "Please check the application fields and reload the form.",
    };
  }
}
