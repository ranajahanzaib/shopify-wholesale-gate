import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { z } from "zod";
import db from "../db.server";
import { call, supportedPlan } from "./provision.server";
import { PublicError } from "./public-error.server";
import { evidenceUsable } from "./storage.server";

const demoShop = (domain: string) =>
  process.env.WHOLESALE_DEMO === "true" &&
  process.env.NODE_ENV !== "production" &&
  ["demo.invalid", "plus.demo.invalid", "unsupported.demo.invalid"].includes(
    domain,
  );
export const commercialSettings = z.object({
  terms: z.string().min(1).max(200),
  shippingEdit: z.boolean(),
  checkoutToDraft: z.boolean(),
  taxExempt: z.boolean(),
  roleId: z.string().max(200).optional(),
});
const locationSchema = commercialSettings.omit({ roleId: true }).extend({
  id: z.string(),
  name: z.string(),
  catalogs: z.array(z.string()),
});
const snapshotSchema = z.object({
  id: z.string(),
  name: z.string(),
  contact: z.string().nullable(),
  locations: z.array(locationSchema),
  roles: z.array(z.object({ location: z.string(), role: z.string() })),
  availableRoles: z.array(z.object({ id: z.string(), name: z.string() })),
});
type Snapshot = z.infer<typeof snapshotSchema>;
type Settings = z.infer<typeof commercialSettings>;
function locationSettings(snapshot: Snapshot, id: string): Settings {
  const location = snapshot.locations.find((l) => l.id === id);
  const roles = snapshot.roles.filter((r) => r.location === id);
  if (!location || roles.length > 1)
    throw new PublicError("Location role configuration requires manual review");
  return {
    ...commercialSettings.parse(location),
    roleId: roles[0]?.role || "NONE",
  };
}
function validateRole(snapshot: Snapshot, role: string | undefined) {
  if (
    role &&
    role !== "NONE" &&
    (!snapshot.contact || !snapshot.availableRoles.some((r) => r.id === role))
  )
    throw new PublicError("Contact role is unavailable");
}
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
function normalize(s: Snapshot): Snapshot {
  return {
    ...s,
    locations: s.locations
      .map((l) => ({ ...l, catalogs: [...l.catalogs].sort() }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    roles: [...s.roles].sort((a, b) =>
      (a.location + a.role).localeCompare(b.location + b.role),
    ),
    availableRoles: [...s.availableRoles].sort((a, b) =>
      a.id.localeCompare(b.id),
    ),
  };
}
export async function companySnapshot(
  applicationId: string,
  shopId: string,
): Promise<Snapshot> {
  const app = await db.application.findFirst({
    where: { id: applicationId, shopId, status: "Active" },
    include: {
      shop: true,
      workflow: true,
      decisions: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!app?.workflow?.remoteId || !app.shop.installed)
    throw new PublicError("Active account unavailable");
  if (demoShop(app.shop.domain)) {
    const approved = app.decisions.find((d) => d.outcome === "Approved");
    const original = z
      .object({
        terms: z.string(),
        catalog: z.string(),
        role: z.string(),
        shippingEdit: z.string().optional(),
        tax: z.string().optional(),
      })
      .parse(
        approved?.settings || {
          terms: "demo:net30",
          catalog: "demo:catalog",
          role: "Ordering only",
        },
      );
    const completed = await db.commercialChange.findMany({
      where: { applicationId, state: "Complete" },
      orderBy: { createdAt: "asc" },
    });
    const id = app.workflow.remoteId + "/location";
    const settings: Settings = {
      terms: original.terms,
      shippingEdit: original.shippingEdit === "yes",
      checkoutToDraft: false,
      taxExempt: original.tax === "exempt",
    };
    let role = original.role;
    for (const change of completed)
      if (change.locationId === id) {
        const { roleId, ...values } = commercialSettings.parse(change.proposed);
        Object.assign(settings, values);
        if (roleId !== undefined) role = roleId;
      }
    return normalize({
      id: app.workflow.remoteId,
      name: app.business,
      contact: "demo:contact",
      locations: [
        { id, name: app.business, ...settings, catalogs: [original.catalog] },
      ],
      roles: role === "NONE" ? [] : [{ location: id, role }],
      availableRoles: [
        { id: "Ordering only", name: "Ordering only" },
        { id: "Location admin", name: "Location admin" },
      ],
    });
  }
  const raw = await call(app.shop.domain, "VerifyCompany", {
    id: app.workflow.remoteId,
  });
  const c = raw.company;
  if (
    !c ||
    c.contactRoles.pageInfo.hasNextPage ||
    c.locations.pageInfo.hasNextPage ||
    c.mainContact?.roleAssignments.pageInfo.hasNextPage ||
    c.locations.nodes.some(
      (l) => l.catalogs.pageInfo.hasNextPage || !l.buyerExperienceConfiguration,
    )
  )
    throw new PublicError("Company configuration is incomplete");
  return normalize(
    snapshotSchema.parse({
      id: c.id,
      name: c.name,
      contact: c.mainContact?.id || null,
      availableRoles: c.contactRoles.nodes,
      locations: c.locations.nodes.map((l) => ({
        id: l.id,
        name: l.name,
        taxExempt: l.taxSettings.taxExempt,
        terms:
          l.buyerExperienceConfiguration?.paymentTermsTemplate?.id || "PAY_NOW",
        shippingEdit: l.buyerExperienceConfiguration?.editableShippingAddress,
        checkoutToDraft: l.buyerExperienceConfiguration?.checkoutToDraft,
        catalogs: l.catalogs.nodes.map((x) => x.id),
      })),
      roles:
        c.mainContact?.roleAssignments.nodes.map((a) => ({
          location: a.companyLocation.id,
          role: a.role.id,
        })) || [],
    }),
  );
}
export async function syncCompany(
  applicationId: string,
  shopId: string,
  accept = false,
) {
  const snapshot = await companySnapshot(applicationId, shopId);
  const fingerprint = hash(snapshot);
  const prior = await db.companySync.findUnique({ where: { applicationId } });
  const sync = await db.companySync.upsert({
    where: { applicationId },
    create: { applicationId, snapshot, fingerprint },
    update: {
      snapshot,
      fingerprint,
      syncedAt: new Date(),
      drift: accept
        ? false
        : !!prior && (prior.drift || prior.fingerprint !== fingerprint),
      ...(!prior
        ? {}
        : accept
          ? { previousSnapshot: Prisma.DbNull }
          : !prior.drift && prior.fingerprint !== fingerprint
            ? { previousSnapshot: prior.snapshot as Prisma.InputJsonValue }
            : {}),
    },
  });
  if (sync.drift && !prior?.drift) {
    const shop = await db.shop.findUniqueOrThrow({ where: { id: shopId } });
    const email = z
      .email()
      .safeParse(
        (shop.settings as { notificationEmail?: string }).notificationEmail,
      );
    if (email.success)
      await db.outbox.upsert({
        where: { key: "drift:" + applicationId + ":" + fingerprint },
        create: {
          shopId,
          kind: "drift-email",
          key: "drift:" + applicationId + ":" + fingerprint,
          payload: { email: email.data },
        },
        update: {},
      });
    await db.auditEvent.create({
      data: {
        shopId,
        actor: "worker",
        action: "company.drift",
        entity: applicationId,
      },
    });
  }
  return { snapshot, fingerprint, sync };
}
export async function acknowledgeDrift(
  shopId: string,
  applicationId: string,
  actor: string,
  fingerprint: string,
  note: string,
) {
  if (note.trim().length < 5 || note.length > 2000)
    throw new PublicError("Review notes are required");
  const snapshot = await companySnapshot(applicationId, shopId);
  if (hash(snapshot) !== fingerprint)
    throw new PublicError("Configuration changed. Reload before reviewing.");
  await db.$transaction(async (tx) => {
    const claim = await tx.companySync.updateMany({
      where: { applicationId, fingerprint, drift: true },
      data: {
        drift: false,
        previousSnapshot: Prisma.DbNull,
        syncedAt: new Date(),
      },
    });
    if (!claim.count) throw new PublicError("No matching change to review");
    await tx.decision.create({
      data: {
        applicationId,
        actor,
        outcome: "External change reviewed",
        settings: { fingerprint, note: note.trim() },
      },
    });
    await tx.auditEvent.create({
      data: {
        shopId,
        actor,
        action: "company.drift.reviewed",
        entity: applicationId,
      },
    });
  });
}
async function validateSettings(
  shopId: string,
  applicationId: string,
  settings: Settings,
) {
  const app = await db.application.findFirst({
    where: { id: applicationId, shopId, status: "Active" },
    include: { shop: true, documents: true },
  });
  if (!app?.shop.installed) throw new PublicError("Account unavailable");
  if (
    settings.taxExempt &&
    !app.documents.some(
      (d) =>
        d.review === "Reviewed" &&
        ["Resale certificate", "VAT registration", "Tax exemption"].includes(
          d.category,
        ) &&
        evidenceUsable(d.scanStatus, app.shop.domain) &&
        (!d.expiresAt || d.expiresAt > new Date()),
    )
  )
    throw new PublicError(
      "Current reviewed evidence is required for tax exemption",
    );
  if (demoShop(app.shop.domain)) {
    if (
      app.shop.domain === "unsupported.demo.invalid" ||
      !["demo:net30", "demo:net60", "PAY_NOW"].includes(settings.terms)
    )
      throw new PublicError("Unsupported terms or plan");
  } else {
    const ready = await call(app.shop.domain, "Readiness", {});
    if (
      !supportedPlan(
        ready.shop.plan.publicDisplayName,
        ready.shop.plan.shopifyPlus,
      ) ||
      (settings.terms !== "PAY_NOW" &&
        !ready.paymentTermsTemplates.some((t) => t.id === settings.terms))
    )
      throw new PublicError("Shopify plan or payment terms unavailable");
  }
  return app;
}
export async function proposeChange(
  shopId: string,
  applicationId: string,
  actor: string,
  locationId: string,
  proposed: Settings,
  reason: string,
) {
  const settings = commercialSettings.parse(proposed);
  if (reason.trim().length < 5 || reason.length > 2000)
    throw new PublicError("A reason is required");
  await validateSettings(shopId, applicationId, settings);
  const { snapshot, fingerprint } = await syncCompany(applicationId, shopId);
  const location = snapshot.locations.find((l) => l.id === locationId);
  if (!location) throw new PublicError("Location unavailable");
  const previous = locationSettings(snapshot, locationId);
  settings.roleId ||= previous.roleId;
  validateRole(snapshot, settings.roleId);
  if (hash(previous) === hash(settings))
    throw new PublicError("No settings changed");
  return db.$transaction(async (tx) => {
    if (
      await tx.commercialChange.findFirst({
        where: {
          applicationId,
          state: {
            in: ["Proposed", "Approved", "Applying", "Repair required"],
          },
        },
      })
    )
      throw new PublicError("Resolve the existing change first");
    const change = await tx.commercialChange.create({
      data: {
        applicationId,
        locationId,
        previous,
        proposed: settings,
        fingerprint,
        reason: reason.trim(),
        requestedBy: actor,
      },
    });
    await tx.auditEvent.create({
      data: { shopId, actor, action: "commercial.proposed", entity: change.id },
    });
    return change;
  });
}
export async function reviewChange(
  shopId: string,
  id: string,
  actor: string,
  scopes: string[],
  approve: boolean,
) {
  const change = await db.commercialChange.findFirst({
    where: { id, application: { shopId } },
    include: { application: { include: { shop: true } } },
  });
  if (!change || change.state !== "Proposed")
    throw new PublicError("Change is no longer pending");
  if (approve) {
    if (
      !demoShop(change.application.shop.domain) &&
      !scopes.includes("write_companies")
    )
      throw new PublicError(
        "Shopify staff permission to update companies is required",
      );
    await validateSettings(
      shopId,
      change.applicationId,
      commercialSettings.parse(change.proposed),
    );
    const snapshot = await companySnapshot(change.applicationId, shopId);
    validateRole(snapshot, commercialSettings.parse(change.proposed).roleId);
    if (hash(snapshot) !== change.fingerprint)
      throw new PublicError(
        "Shopify configuration changed. Reject this proposal and create a new one.",
      );
  }
  await db.$transaction(async (tx) => {
    const claim = await tx.commercialChange.updateMany({
      where: { id, state: "Proposed" },
      data: {
        state: approve ? "Approved" : "Rejected",
        approvedBy: actor,
        authorizedScopes: scopes.join(","),
      },
    });
    if (!claim.count) throw new PublicError("Change was already reviewed");
    await tx.auditEvent.create({
      data: {
        shopId,
        actor,
        action: approve ? "commercial.approved" : "commercial.rejected",
        entity: id,
      },
    });
    if (approve)
      await tx.outbox.create({
        data: {
          shopId,
          kind: "commercial-change",
          key: "commercial:" + id,
          payload: { changeId: id },
        },
      });
  });
}
function expectedSnapshot(
  snapshot: Snapshot,
  locationId: string,
  settings: Settings,
) {
  const { roleId, ...values } = settings;
  return normalize({
    ...snapshot,
    locations: snapshot.locations.map((l) =>
      l.id === locationId ? { ...l, ...values } : l,
    ),
    roles:
      roleId === undefined
        ? snapshot.roles
        : [
            ...snapshot.roles.filter((r) => r.location !== locationId),
            ...(roleId === "NONE"
              ? []
              : [{ location: locationId, role: roleId }]),
          ],
  });
}
async function finishChange(id: string, shopId: string, snapshot: Snapshot) {
  await db.$transaction(async (tx) => {
    const change = await tx.commercialChange.findUniqueOrThrow({
      where: { id },
    });
    await tx.commercialChange.update({
      where: { id },
      data: { state: "Complete", error: null },
    });
    await tx.decision.create({
      data: {
        applicationId: change.applicationId,
        actor: change.approvedBy!,
        outcome: "Commercial change",
        settings: {
          changeId: id,
          previous: change.previous,
          proposed: change.proposed,
        },
      },
    });
    await tx.companySync.upsert({
      where: { applicationId: change.applicationId },
      create: {
        applicationId: change.applicationId,
        snapshot,
        fingerprint: hash(snapshot),
      },
      update: {
        snapshot,
        fingerprint: hash(snapshot),
        drift: false,
        previousSnapshot: Prisma.DbNull,
        syncedAt: new Date(),
      },
    });
    await tx.auditEvent.create({
      data: {
        shopId,
        actor: change.approvedBy!,
        action: "commercial.verified",
        entity: id,
      },
    });
  });
}
export async function applyChange(id: string, shopId: string) {
  const claim = await db.commercialChange.updateMany({
    where: { id, state: "Approved", application: { shopId } },
    data: { state: "Applying" },
  });
  if (!claim.count) return;
  const change = await db.commercialChange.findUniqueOrThrow({ where: { id } });
  let remoteStarted = false;
  try {
    const app = await validateSettings(
      shopId,
      change.applicationId,
      commercialSettings.parse(change.proposed),
    );
    const approver = await db.merchantUser.findUnique({
      where: { shopId_staffId: { shopId, staffId: change.approvedBy || "" } },
    });
    if (
      !demoShop(app.shop.domain) &&
      (!approver ||
        !["Owner", "Finance"].includes(approver.role) ||
        !change.authorizedScopes?.split(",").includes("write_companies"))
    )
      throw new PublicError("Approver permission unavailable");
    const before = await companySnapshot(change.applicationId, shopId);
    if (hash(before) !== change.fingerprint) {
      await db.commercialChange.update({
        where: { id },
        data: {
          state: "Conflict",
          error: "Shopify configuration changed before execution",
        },
      });
      return;
    }
    const proposed = commercialSettings.parse(change.proposed);
    validateRole(before, proposed.roleId);
    const expected = expectedSnapshot(before, change.locationId, proposed);
    if (!demoShop(app.shop.domain)) {
      remoteStarted = true;
      const previous = commercialSettings.parse(change.previous);
      if (
        previous.terms !== proposed.terms ||
        previous.shippingEdit !== proposed.shippingEdit ||
        previous.checkoutToDraft !== proposed.checkoutToDraft
      )
        await call(app.shop.domain, "UpdateCommercialLocation", {
          location: change.locationId,
          input: {
            buyerExperienceConfiguration: {
              paymentTermsTemplateId:
                proposed.terms === "PAY_NOW" ? null : proposed.terms,
              editableShippingAddress: proposed.shippingEdit,
              checkoutToDraft: proposed.checkoutToDraft,
            },
          },
        });
      if (previous.taxExempt !== proposed.taxExempt)
        await call(app.shop.domain, "UpdateLocationTax", {
          location: change.locationId,
          exempt: proposed.taxExempt,
        });
      if (previous.roleId !== proposed.roleId) {
        const raw = await call(app.shop.domain, "VerifyCompany", {
          id: before.id,
        });
        const contact = raw.company?.mainContact;
        if (!contact || contact.roleAssignments.pageInfo.hasNextPage)
          throw new PublicError("Contact unavailable");
        const assignments = contact.roleAssignments.nodes.filter(
          (a) => a.companyLocation.id === change.locationId,
        );
        if (
          assignments.length > 1 ||
          (assignments[0]?.role.id || "NONE") !== previous.roleId
        )
          throw new PublicError("Contact permissions changed");
        if (assignments.length)
          await call(app.shop.domain, "RevokeRole", {
            location: change.locationId,
            assignments: assignments.map((a) => a.id),
          });
        if (proposed.roleId && proposed.roleId !== "NONE")
          await call(app.shop.domain, "AssignRole", {
            location: change.locationId,
            roles: [
              {
                companyContactId: contact.id,
                companyContactRoleId: proposed.roleId,
              },
            ],
          });
      }
      const after = await companySnapshot(change.applicationId, shopId);
      if (hash(after) !== hash(expected))
        throw new PublicError("Shopify verification incomplete");
    }
    await finishChange(id, shopId, expected);
  } catch {
    await db.commercialChange.update({
      where: { id },
      data: {
        state: remoteStarted ? "Repair required" : "Conflict",
        error: remoteStarted
          ? "Inspect Shopify and verify the result before further changes."
          : "Preflight failed. Review permissions, evidence and configuration.",
      },
    });
  }
}
export async function reconcileChange(
  shopId: string,
  id: string,
  actor: string,
) {
  const change = await db.commercialChange.findFirst({
    where: { id, state: "Repair required", application: { shopId } },
  });
  if (!change) throw new PublicError("Change unavailable");
  const actual = await companySnapshot(change.applicationId, shopId);
  const previous = commercialSettings.parse(change.previous);
  const location = actual.locations.find((l) => l.id === change.locationId);
  if (!location) throw new PublicError("Location unavailable");
  const desired = commercialSettings.parse(change.proposed);
  const baseline = expectedSnapshot(actual, change.locationId, previous);
  if (
    hash(baseline) !== change.fingerprint ||
    hash(locationSettings(actual, change.locationId)) !== hash(desired)
  )
    throw new PublicError(
      "Shopify does not match the approved change. Repair it in Shopify first.",
    );
  const claim = await db.commercialChange.updateMany({
    where: { id, state: "Repair required" },
    data: { state: "Applying" },
  });
  if (!claim.count) throw new PublicError("Change already claimed");
  await finishChange(id, shopId, actual);
  await db.auditEvent.create({
    data: { shopId, actor, action: "commercial.reconciled", entity: id },
  });
}
