import { z } from "zod";
import db from "../db.server";
import { options } from "./options.server";
import { presetSettings } from "./preset-policy";
import { markets, supportedPlan } from "./provision.server";
import { PublicError } from "./public-error.server";
export async function resourceChoices(domain: string) {
  if (
    process.env.WHOLESALE_DEMO === "true" &&
    process.env.NODE_ENV !== "production" &&
    ["demo.invalid", "plus.demo.invalid", "unsupported.demo.invalid"].includes(
      domain,
    )
  ) {
    const supported = domain !== "unsupported.demo.invalid";
    return {
      plan: supported
        ? domain === "plus.demo.invalid"
          ? "Plus"
          : "Basic"
        : "Unsupported",
      supported,
      terms: [
        { id: "demo:net30", name: "Net 30" },
        { id: "demo:net60", name: "Net 60" },
      ],
      catalogs: supported
        ? [{ id: "demo:catalog", title: "Trade catalog" }]
        : [],
      inventory: [
        {
          name: "Trade market",
          status: "ACTIVE",
          catalogs: [
            { id: "demo:catalog", title: "Trade catalog", status: "ACTIVE" },
          ],
        },
      ],
      capacity: domain === "plus.demo.invalid" ? null : 1,
    };
  }
  const o = await options(domain);
  const supported = supportedPlan(
    o.shop.plan.publicDisplayName,
    o.shop.plan.shopifyPlus,
  );
  const inventory = supported ? await markets(domain) : [];
  return {
    plan: o.shop.plan.publicDisplayName,
    supported,
    terms: o.paymentTermsTemplates,
    catalogs: o.catalogs,
    inventory: inventory.map((m) => ({
      name: m.name,
      status: m.status,
      catalogs: m.catalogs.nodes,
    })),
    capacity: o.shop.plan.shopifyPlus ? null : "capacity" in o ? o.capacity : 0,
  };
}
export async function validatePreset(
  domain: string,
  settings: z.infer<typeof presetSettings>,
) {
  const choices = await resourceChoices(domain);
  if (
    !choices.supported ||
    !choices.terms.some((t) => t.id === settings.terms) ||
    !choices.catalogs.some((c) => c.id === settings.catalog)
  )
    throw new PublicError(
      "Selected Shopify resources are unavailable for this plan",
    );
}
export async function selectedPreset(shopId: string, id: string) {
  const preset = await db.approvalPreset.findFirst({
    where: { id, shopId, enabled: true },
  });
  if (!preset) throw new PublicError("Approval preset is unavailable");
  return { ...preset, settings: presetSettings.parse(preset.settings) };
}
