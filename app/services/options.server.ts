import { z } from "zod";
import {
  call,
  catalogCapacity,
  markets,
  supportedPlan,
} from "./provision.server";
export async function options(domain: string) {
  const result = z
    .object({
      shop: z.object({
        plan: z.object({
          publicDisplayName: z.string(),
          shopifyPlus: z.boolean(),
        }),
      }),
      paymentTermsTemplates: z.array(
        z.object({ id: z.string(), name: z.string() }),
      ),
    })
    .parse(await call(domain, "Readiness", {}));
  if (
    !supportedPlan(
      result.shop.plan.publicDisplayName,
      result.shop.plan.shopifyPlus,
    )
  )
    return { ...result, catalogs: [] };
  if (!result.shop.plan.shopifyPlus) {
    const inventory = await markets(domain);
    const capacity = catalogCapacity(
      inventory.flatMap((m) =>
        m.catalogs.nodes.map((c) => ({
          catalogActive: c.status === "ACTIVE",
          marketActive: m.status === "ACTIVE",
        })),
      ),
      false,
    );
    const catalogs =
      inventory.flatMap((m) =>
        m.status === "ACTIVE"
          ? m.catalogs.nodes.filter((c) => c.status === "ACTIVE")
          : [],
      ).length <= 3
        ? inventory
            .filter(
              (m) =>
                m.status === "ACTIVE" &&
                m.conditions.companyLocationsCondition?.applicationLevel ===
                  "SPECIFIED" &&
                m.catalogs.nodes.filter((c) => c.status === "ACTIVE").length ===
                  1,
            )
            .map((m) => ({
              id:
                m.id +
                "|" +
                m.catalogs.nodes.find((c) => c.status === "ACTIVE")!.id,
              title:
                m.name +
                " · " +
                m.catalogs.nodes.find((c) => c.status === "ACTIVE")!.title,
            }))
        : [];
    return { ...result, catalogs, capacity };
  }
  const catalogs = z
    .object({
      catalogs: z.object({
        nodes: z.array(
          z.object({ id: z.string(), title: z.string(), status: z.string() }),
        ),
      }),
    })
    .parse(await call(domain, "Options", {}));
  return {
    ...result,
    catalogs: catalogs.catalogs.nodes.filter((c) => c.status === "ACTIVE"),
  };
}
