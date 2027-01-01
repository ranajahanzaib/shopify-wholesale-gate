import { Kind, parse, print } from "graphql";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import db from "../db.server";
import type * as G from "../generated/admin";
import { canProvision } from "./tenant.server";
import { applicationSchema } from "./workflow.server";
class ProvisionError extends Error {}
const document = parse(
  readFileSync(resolve("graphql/operations/admin.graphql"), "utf8"),
);
const operations = new Map(
  document.definitions
    .filter((d) => d.kind === Kind.OPERATION_DEFINITION)
    .map((d) => [d.name?.value, print(d)]),
);
export function supportedPlan(name: string, plus: boolean) {
  return plus || ["Basic", "Grow", "Advanced"].includes(name);
}
export function catalogCapacity(
  assignments: { catalogActive: boolean; marketActive: boolean }[],
  plus: boolean,
) {
  return plus
    ? Infinity
    : Math.max(
        0,
        3 - assignments.filter((a) => a.catalogActive && a.marketActive).length,
      );
}
type Results = {
  Readiness: G.ReadinessQuery;
  FindCompany: G.FindCompanyQuery;
  FindCustomer: G.FindCustomerQuery;
  CreateCompany: G.CreateCompanyMutation;
  AssignRole: G.AssignRoleMutation;
  AddCatalog: G.AddCatalogMutation;
  VerifyCompany: G.VerifyCompanyQuery;
  Options: G.OptionsQuery;
  CheckCatalog: G.CheckCatalogQuery;
  Markets: G.MarketsQuery;
  AddMarketLocation: G.AddMarketLocationMutation;
  CompanyList: G.CompanyListQuery;
  CreateLocation: G.CreateLocationMutation;
  AssignCustomer: G.AssignCustomerMutation;
  AssignMainContact: G.AssignMainContactMutation;
  UpdateCommercialLocation: G.UpdateCommercialLocationMutation;
  UpdateLocationTax: G.UpdateLocationTaxMutation;
  RevokeRole: G.RevokeRoleMutation;
};
export async function call<K extends keyof Results>(
  domain: string,
  operation: K,
  variables: Record<string, unknown>,
): Promise<Results[K]> {
  const { unauthenticated } = await import("../shopify.server");
  const { admin } = await unauthenticated.admin(domain);
  const response = await admin.graphql(operations.get(operation)!, {
    variables,
  });
  const body = (await response.json()) as {
    data?: Record<string, unknown>;
    errors?: unknown;
  };
  if (body.errors || !body.data)
    throw new ProvisionError("Shopify GraphQL request failed");
  for (const v of Object.values(body.data)) {
    if (
      v &&
      typeof v === "object" &&
      "userErrors" in v &&
      Array.isArray(v.userErrors) &&
      v.userErrors.length
    )
      throw new ProvisionError("Shopify rejected the mutation");
  }
  return body.data as Results[K];
}
const marketPage = z.object({
  markets: z.object({
    pageInfo: z.object({
      hasNextPage: z.boolean(),
      endCursor: z.string().nullable(),
    }),
    nodes: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        status: z.string(),
        conditions: z.object({
          companyLocationsCondition: z
            .object({ applicationLevel: z.string().nullable() })
            .nullable(),
        }),
        catalogs: z.object({
          pageInfo: z.object({ hasNextPage: z.boolean() }),
          nodes: z.array(
            z.object({ id: z.string(), title: z.string(), status: z.string() }),
          ),
        }),
      }),
    ),
  }),
});
export async function markets(domain: string) {
  const all: z.infer<typeof marketPage>["markets"]["nodes"] = [];
  let after: string | null = null;
  for (let i = 0; i < 50; i++) {
    const page = z
      .object({
        markets: z.object({
          pageInfo: z.object({
            hasNextPage: z.boolean(),
            endCursor: z.string().nullable(),
          }),
          nodes: z.array(z.unknown()),
        }),
      })
      .parse(await call(domain, "Markets", { after }));
    // Fetching is bounded; refuse incomplete catalog membership information.
    const parsed = marketPage.parse({ markets: page.markets });
    if (parsed.markets.nodes.some((m) => m.catalogs.pageInfo.hasNextPage))
      throw new ProvisionError("Market catalog list incomplete");
    all.push(...parsed.markets.nodes);
    if (!parsed.markets.pageInfo.hasNextPage) return all;
    after = parsed.markets.pageInfo.endCursor;
    if (!after) break;
  }
  throw new ProvisionError("Market list incomplete");
}
export async function provision(id: string) {
  const claim = await db.workflow.updateMany({
    where: { applicationId: id, state: "PENDING" },
    data: { state: "RUNNING", attempts: { increment: 1 } },
  });
  if (!claim.count) return;
  const w = await db.workflow.findUniqueOrThrow({
    where: { applicationId: id },
    include: {
      application: {
        include: {
          shop: true,
          decisions: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });
  const app = w.application;
  const checkpoint = async (step: string, remoteId?: string) =>
    db.workflow.update({
      where: { id: w.id },
      data: { step, ...(remoteId ? { remoteId } : {}) },
    });
  try {
    if (
      !app.shop.installed ||
      !app.decisions[0] ||
      app.decisions[0].outcome !== "Approved"
    )
      throw new ProvisionError("Approval or installation unavailable");
    const demo =
      process.env.WHOLESALE_DEMO === "true" &&
      process.env.NODE_ENV !== "production" &&
      [
        "demo.invalid",
        "plus.demo.invalid",
        "unsupported.demo.invalid",
      ].includes(app.shop.domain);
    if (demo) {
      if (app.shop.domain === "unsupported.demo.invalid")
        throw new ProvisionError("Native B2B unavailable");
      const config = z
        .object({
          assignments: z
            .array(
              z.object({
                catalogActive: z.boolean(),
                marketActive: z.boolean(),
              }),
            )
            .optional(),
        })
        .parse(app.shop.settings);
      if (
        app.shop.domain === "demo.invalid" &&
        catalogCapacity(config.assignments || [], false) === 0
      )
        throw new ProvisionError("Catalog assignment capacity exhausted");
      await checkpoint("VERIFIED", "demo:company:" + id);
    } else {
      const data = applicationSchema.parse(app.payload);
      const settings = z
        .object({
          terms: z.string(),
          catalog: z.string(),
          role: z.string(),
          tax: z.string().optional(),
          shippingEdit: z.string().optional(),
        })
        .parse(app.decisions[0].settings);
      const proof = z
        .object({ authorizedScopes: z.string().optional() })
        .parse(app.decisions[0].settings);
      if (
        !canProvision(
          (proof.authorizedScopes || "").split(","),
          settings.catalog,
        )
      )
        throw new ProvisionError("Reviewer Shopify permissions unavailable");
      const readiness = await call(app.shop.domain, "Readiness", {});
      const r = z
        .object({
          shop: z.object({
            plan: z.object({
              shopifyPlus: z.boolean(),
              publicDisplayName: z.string(),
            }),
          }),
          paymentTermsTemplates: z.array(z.object({ id: z.string() })),
        })
        .parse(readiness);

      if (!r.paymentTermsTemplates.some((t) => t.id === settings.terms))
        throw new ProvisionError("Payment terms unavailable");
      let catalogId = settings.catalog;
      let marketId: string | undefined;
      if (
        !supportedPlan(r.shop.plan.publicDisplayName, r.shop.plan.shopifyPlus)
      )
        throw new ProvisionError("Native B2B plan unavailable");
      if (r.shop.plan.shopifyPlus) {
        const catalog = z
          .object({
            catalog: z
              .object({
                id: z.string(),
                status: z.string(),
                __typename: z.string(),
              })
              .nullable(),
          })
          .parse(
            await call(app.shop.domain, "CheckCatalog", {
              id: settings.catalog,
            }),
          ).catalog;
        if (
          !catalog ||
          catalog.status !== "ACTIVE" ||
          catalog.__typename !== "CompanyLocationCatalog"
        )
          throw new ProvisionError("Active company location catalog required");
      } else {
        const inventory = await markets(app.shop.domain);
        const capacity = catalogCapacity(
          inventory.flatMap((m) =>
            m.catalogs.nodes.map((c) => ({
              catalogActive: c.status === "ACTIVE",
              marketActive: m.status === "ACTIVE",
            })),
          ),
          false,
        );
        if (
          capacity === 0 &&
          inventory.flatMap((m) =>
            m.status === "ACTIVE"
              ? m.catalogs.nodes.filter((c) => c.status === "ACTIVE")
              : [],
          ).length > 3
        )
          throw new ProvisionError("Catalog assignment limit exceeded");
        const [selectedMarket, expectedCatalog] = settings.catalog.split("|");
        const market = inventory.find(
          (m) =>
            m.id === selectedMarket &&
            m.status === "ACTIVE" &&
            m.conditions.companyLocationsCondition?.applicationLevel ===
              "SPECIFIED",
        );
        const active =
          market?.catalogs.nodes.filter((c) => c.status === "ACTIVE") || [];
        const decision = z
          .object({ shared: z.string().optional() })
          .parse(app.decisions[0].settings);
        if (
          !market ||
          active.length !== 1 ||
          active[0].id !== expectedCatalog ||
          decision.shared !== "yes" ||
          inventory.flatMap((m) =>
            m.status === "ACTIVE"
              ? m.catalogs.nodes.filter((c) => c.status === "ACTIVE")
              : [],
          ).length > 3
        )
          throw new ProvisionError(
            "Market impact or assignment capacity requires review",
          );
        marketId = market.id;
        catalogId = active[0].id;
      }
      if (!["Ordering only", "Location admin"].includes(settings.role))
        throw new ProvisionError("Invalid contact role");
      if (!data.city || !data.postalCode)
        throw new ProvisionError("City and postal code required");
      const byName = await call(app.shop.domain, "FindCompany", {
        query: "name:" + JSON.stringify(data.business),
      });
      if (
        byName.companies.nodes.some(
          (c) =>
            c.name.trim().toLowerCase() === data.business.trim().toLowerCase(),
        )
      )
        throw new ProvisionError("Existing business requires reconciliation");
      const found = await call(app.shop.domain, "FindCompany", {
        query: "external_id:" + app.reference,
      });
      const companies = z
        .object({
          companies: z.object({
            nodes: z.array(
              z.object({ id: z.string(), externalId: z.string().nullable() }),
            ),
          }),
        })
        .parse(found);
      if (companies.companies.nodes.length)
        throw new ProvisionError("Existing company requires reconciliation");
      const customer = await call(app.shop.domain, "FindCustomer", {
        query: "email:" + data.email.replace(/[^a-zA-Z0-9@._+-]/g, ""),
      });
      const matches = customer.customers.nodes.filter(
        (c) =>
          c.defaultEmailAddress?.emailAddress?.toLowerCase() ===
          data.email.toLowerCase(),
      );
      const link = z
        .object({ existingCustomer: z.string().optional() })
        .parse(app.decisions[0].settings).existingCustomer;
      if (
        matches.length > 1 ||
        matches.some((c) => c.companyContactProfiles.length > 0) ||
        (matches.length === 1 && link !== matches[0].id) ||
        (link && matches.length !== 1)
      )
        throw new ProvisionError(
          "Existing customer requires assignment review",
        );
      if (
        data.shipping &&
        (!data.shippingCity || !data.shippingPostal || !data.shippingCountry)
      )
        throw new ProvisionError("Complete shipping address required");
      // Persist the uncertainty boundary before issuing a non-idempotent mutation.
      await checkpoint("CREATE_UNCERTAIN");
      const created = await call(app.shop.domain, "CreateCompany", {
        input: {
          company: { name: data.business, externalId: app.reference },
          ...(matches.length
            ? {}
            : {
                companyContact: {
                  firstName: data.firstName,
                  lastName: data.lastName,
                  email: data.email,
                },
              }),
          companyLocation: {
            name: data.locationName || data.business,
            externalId: app.reference,
            billingSameAsShipping: !data.shipping,
            taxExempt: settings.tax === "exempt",
            billingAddress: {
              address1: data.address,
              city: data.city,
              zip: data.postalCode,
              zoneCode: data.zone || undefined,
              countryCode: data.billingCountry || data.country,
            },
            shippingAddress: data.shipping
              ? {
                  address1: data.shipping,
                  city: data.shippingCity,
                  zip: data.shippingPostal,
                  zoneCode: data.shippingZone || undefined,
                  countryCode: data.shippingCountry,
                }
              : {
                  address1: data.address,
                  city: data.city,
                  zip: data.postalCode,
                  zoneCode: data.zone || undefined,
                  countryCode: data.billingCountry || data.country,
                },
            buyerExperienceConfiguration: {
              paymentTermsTemplateId: settings.terms,
              editableShippingAddress: settings.shippingEdit === "yes",
            },
          },
        },
      });
      const c = z
        .object({
          companyCreate: z.object({
            company: z
              .object({
                id: z.string(),
                mainContact: z.object({ id: z.string() }).nullable(),
                locations: z.object({
                  nodes: z.array(z.object({ id: z.string() })),
                }),
                contactRoles: z.object({
                  nodes: z.array(
                    z.object({ id: z.string(), name: z.string() }),
                  ),
                }),
              })
              .nullable(),
          }),
        })
        .parse(created).companyCreate.company;
      if (!c)
        throw new ProvisionError("Company creation requires reconciliation");
      await checkpoint("COMPANY_CREATED", c.id);
      let contact = c.mainContact?.id;
      if (matches.length) {
        const assigned = await call(app.shop.domain, "AssignCustomer", {
          company: c.id,
          customer: matches[0].id,
        });
        contact = assigned.companyAssignCustomerAsContact?.companyContact?.id;
        if (!contact)
          throw new ProvisionError(
            "Existing customer assignment requires repair",
          );
        await call(app.shop.domain, "AssignMainContact", {
          company: c.id,
          contact,
        });
      }
      const location = c.locations.nodes[0]?.id,
        role = c.contactRoles.nodes.find((x) => x.name === settings.role)?.id;
      if (!location || !contact || !role)
        throw new ProvisionError("Contact role requires review");
      const current = await call(app.shop.domain, "VerifyCompany", {
        id: c.id,
      });
      const assigned = current.company?.mainContact?.roleAssignments.nodes.some(
        (a) => a.role.id === role && a.companyLocation.id === location,
      );
      if (!assigned)
        await call(app.shop.domain, "AssignRole", {
          location,
          roles: [{ companyContactId: contact, companyContactRoleId: role }],
        });
      await checkpoint("CONTACT_ASSIGNED");
      if (marketId)
        await call(app.shop.domain, "AddMarketLocation", {
          market: marketId,
          location,
        });
      else
        await call(app.shop.domain, "AddCatalog", {
          catalog: catalogId,
          location,
        });
      await checkpoint("CATALOG_CONFIGURED");
      const expectedLocations = [location];
      for (const [index, extra] of (data.additionalLocations || []).entries()) {
        await checkpoint("LOCATION_CREATE_UNCERTAIN");
        const result = await call(app.shop.domain, "CreateLocation", {
          company: c.id,
          input: {
            name: extra.name,
            externalId: app.reference + "-L" + (index + 1),
            billingSameAsShipping: true,
            taxExempt: settings.tax === "exempt",
            shippingAddress: {
              address1: extra.address,
              city: extra.city,
              zip: extra.postalCode,
              zoneCode: extra.zone || undefined,
              countryCode: extra.country,
            },
            buyerExperienceConfiguration: {
              paymentTermsTemplateId: settings.terms,
              editableShippingAddress: settings.shippingEdit === "yes",
            },
          },
        });
        const id = result.companyLocationCreate?.companyLocation?.id;
        if (!id)
          throw new ProvisionError(
            "Additional location requires reconciliation",
          );
        await call(app.shop.domain, "AssignRole", {
          location: id,
          roles: [{ companyContactId: contact, companyContactRoleId: role }],
        });
        if (marketId)
          await call(app.shop.domain, "AddMarketLocation", {
            market: marketId,
            location: id,
          });
        else
          await call(app.shop.domain, "AddCatalog", {
            catalog: catalogId,
            location: id,
          });
        expectedLocations.push(id);
        await checkpoint("ADDITIONAL_LOCATIONS_CREATED");
      }
      const verified = await call(app.shop.domain, "VerifyCompany", {
        id: c.id,
      });
      const v = z
        .object({
          company: z
            .object({
              id: z.string(),
              mainContact: z
                .object({
                  roleAssignments: z.object({
                    nodes: z.array(
                      z.object({
                        role: z.object({ id: z.string() }),
                        companyLocation: z.object({ id: z.string() }),
                      }),
                    ),
                  }),
                })
                .nullable(),
              locations: z.object({
                nodes: z.array(
                  z.object({
                    id: z.string(),
                    taxSettings: z.object({ taxExempt: z.boolean() }),
                    catalogs: z.object({
                      nodes: z.array(z.object({ id: z.string() })),
                    }),
                    buyerExperienceConfiguration: z
                      .object({
                        editableShippingAddress: z.boolean(),
                        paymentTermsTemplate: z
                          .object({ id: z.string() })
                          .nullable(),
                      })
                      .nullable(),
                  }),
                ),
              }),
            })
            .nullable(),
        })
        .parse(verified).company;
      for (const id of expectedLocations) {
        const loc = v?.locations.nodes.find((x) => x.id === id);
        if (
          !loc?.catalogs.nodes.some((x) => x.id === catalogId) ||
          loc.taxSettings.taxExempt !== (settings.tax === "exempt") ||
          loc.buyerExperienceConfiguration?.editableShippingAddress !==
            (settings.shippingEdit === "yes") ||
          loc.buyerExperienceConfiguration?.paymentTermsTemplate?.id !==
            settings.terms ||
          !v?.mainContact?.roleAssignments.nodes.some(
            (x) => x.role.id === role && x.companyLocation.id === id,
          )
        )
          throw new ProvisionError("Location verification incomplete");
      }
      const loc = v?.locations.nodes.find((x) => x.id === location);
      if (
        !loc?.catalogs.nodes.some((x) => x.id === catalogId) ||
        loc.taxSettings.taxExempt !== (settings.tax === "exempt") ||
        loc.buyerExperienceConfiguration?.editableShippingAddress !==
          (settings.shippingEdit === "yes") ||
        loc.buyerExperienceConfiguration?.paymentTermsTemplate?.id !==
          settings.terms ||
        !v?.mainContact?.roleAssignments.nodes.some(
          (x) => x.role.id === role && x.companyLocation.id === location,
        )
      )
        throw new ProvisionError("Shopify verification incomplete");
      await checkpoint("VERIFIED", c.id);
    }
    await db.$transaction([
      db.workflow.update({
        where: { id: w.id },
        data: { state: "COMPLETE", error: null },
      }),
      db.application.update({ where: { id }, data: { status: "Active" } }),
      db.auditEvent.create({
        data: {
          shopId: app.shopId,
          actor: "worker",
          action: "provisioning.verified",
          entity: id,
        },
      }),
      db.outbox.create({
        data: {
          shopId: app.shopId,
          kind: "account-ready",
          key: id + ":ready",
          payload: { email: app.email },
        },
      }),
    ]);
  } catch (e) {
    await db.$transaction([
      db.workflow.update({
        where: { id: w.id },
        data: {
          state: "REPAIR_REQUIRED",
          error:
            e instanceof ProvisionError
              ? e.message
              : "Provisioning failed; review configuration and Shopify state",
        },
      }),
      db.application.update({
        where: { id },
        data: { status: "Provisioning failed" },
      }),
      db.auditEvent.create({
        data: {
          shopId: app.shopId,
          actor: "worker",
          action: "provisioning.repair_required",
          entity: id,
        },
      }),
    ]);
  }
}

export async function reconcile(
  workflowId: string,
  shopId: string,
  actor: string,
) {
  const w = await db.workflow.findFirst({
    where: { id: workflowId, application: { shopId } },
    include: {
      application: {
        include: {
          shop: true,
          decisions: { orderBy: { createdAt: "desc" }, take: 1 },
        },
      },
    },
  });
  if (!w || w.state !== "REPAIR_REQUIRED" || w.step === "PREFLIGHT")
    return false;
  const claim = await db.workflow.updateMany({
    where: { id: w.id, state: "REPAIR_REQUIRED" },
    data: { state: "RECONCILING" },
  });
  if (!claim.count) return false;
  try {
    if (!w.application.shop.installed)
      throw new ProvisionError("Installation unavailable");
    const app = w.application,
      settings = z
        .object({
          terms: z.string(),
          catalog: z.string(),
          role: z.string(),
          tax: z.string().optional(),
        })
        .parse(app.decisions[0]?.settings);
    if (app.decisions[0]?.outcome !== "Approved")
      throw new ProvisionError("Approval unavailable");
    const found = await call(app.shop.domain, "FindCompany", {
      query: "external_id:" + app.reference,
    });
    const matches = found.companies.nodes.filter(
      (c) => c.externalId === app.reference,
    );
    if (matches.length !== 1)
      throw new ProvisionError("Company not uniquely resolved");
    const company = await call(app.shop.domain, "VerifyCompany", {
      id: matches[0].id,
    });
    const catalog = settings.catalog.split("|").at(-1);
    const verified = company.company?.locations.nodes.some(
      (l) =>
        l.catalogs.nodes.some((c) => c.id === catalog) &&
        l.taxSettings.taxExempt === (settings.tax === "exempt") &&
        l.buyerExperienceConfiguration?.paymentTermsTemplate?.id ===
          settings.terms &&
        company.company?.mainContact?.roleAssignments.nodes.some(
          (a) => a.companyLocation.id === l.id && a.role.name === settings.role,
        ),
    );
    const payload = applicationSchema.parse(app.payload);
    const extras = (payload.additionalLocations || []).every((_, i) => {
      const location = company.company?.locations.nodes.find(
        (l) => l.externalId === app.reference + "-L" + (i + 1),
      );
      return (
        !!location &&
        location.taxSettings.taxExempt === (settings.tax === "exempt") &&
        location.catalogs.nodes.some((c) => c.id === catalog) &&
        location.buyerExperienceConfiguration?.paymentTermsTemplate?.id ===
          settings.terms &&
        company.company?.mainContact?.roleAssignments.nodes.some(
          (a) =>
            a.companyLocation.id === location.id &&
            a.role.name === settings.role,
        )
      );
    });
    if (!verified || !extras) {
      await db.workflow.update({
        where: { id: w.id },
        data: { state: "REPAIR_REQUIRED", remoteId: matches[0].id },
      });
      return false;
    }
    await db.$transaction([
      db.workflow.update({
        where: { id: w.id },
        data: { state: "COMPLETE", step: "VERIFIED", remoteId: matches[0].id },
      }),
      db.application.update({
        where: { id: app.id },
        data: { status: "Active" },
      }),
      db.auditEvent.create({
        data: {
          shopId,
          actor,
          action: "provisioning.reconciled",
          entity: app.id,
        },
      }),
      db.outbox.upsert({
        where: { key: app.id + ":ready" },
        create: {
          shopId,
          kind: "account-ready",
          key: app.id + ":ready",
          payload: { email: app.email },
        },
        update: {},
      }),
    ]);
    return true;
  } catch {
    await db.workflow.update({
      where: { id: w.id },
      data: { state: "REPAIR_REQUIRED" },
    });
    return false;
  }
}
