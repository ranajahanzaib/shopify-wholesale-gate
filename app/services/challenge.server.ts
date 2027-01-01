import { z } from "zod";
export function challengeSiteKey() {
  const key = process.env.TURNSTILE_SITE_KEY;
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!!key !== !!secret)
    throw new Error("Challenge configuration is incomplete");
  return key || null;
}
export async function verifyChallenge(value: FormDataEntryValue | null) {
  if (!challengeSiteKey()) return true;
  if (typeof value !== "string" || !value || value.length > 2048) return false;
  try {
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({
          secret: process.env.TURNSTILE_SECRET_KEY!,
          response: value,
        }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!response.ok) return false;
    const result = z
      .object({ success: z.boolean(), action: z.string().optional() })
      .parse(await response.json());
    return result.success && result.action === "wholesale_apply";
  } catch {
    return false;
  }
}
