import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import db from "../db.server";
import { presetSettings } from "./preset-policy";
import { PublicError } from "./public-error.server";
import { evidenceUsable } from "./storage.server";
export const locationSchema = z.object({
  name: z.string().min(1).max(150),
  address: z.string().min(5).max(500),
  city: z.string().min(1).max(100),
  postalCode: z.string().min(1).max(30),
  zone: z.string().max(100).optional(),
  country: z.string().regex(/^[A-Z]{2}$/),
});
export const applicationSchema = z.object({
  additionalLocations: z.array(locationSchema).max(5).optional(),
  business: z.string().trim().min(2).max(200),
  tradingName: z.string().max(200).optional(),
  registration: z.string().max(100).optional(),
  businessType: z.string().max(100).optional(),
  yearsInBusiness: z.string().max(20).optional(),
  industry: z.string().max(100).optional(),
  website: z.string().max(300).optional(),
  country: z.string().regex(/^[A-Z]{2}$/),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.email().max(254),
  phone: z.string().max(50).optional(),
  jobTitle: z.string().max(100).optional(),
  purchasingResponsibility: z.string().max(200).optional(),
  locationName: z.string().max(150).optional(),
  billingCountry: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  address: z.string().min(5).max(500),
  city: z.string().max(100).optional(),
  postalCode: z.string().max(30).optional(),
  zone: z.string().max(100).optional(),
  shipping: z.string().max(500).optional(),
  shippingCity: z.string().max(100).optional(),
  shippingPostal: z.string().max(30).optional(),
  shippingZone: z.string().max(100).optional(),
  shippingCountry: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  volume: z.string().max(100).optional(),
  terms: z.string().max(100).optional(),
  purchasingMethod: z.string().max(100).optional(),
  productCategories: z.string().max(500).optional(),
  purchasingFrequency: z.string().max(100).optional(),
  purchasingNotes: z.string().max(2000).optional(),
  taxNumber: z.string().max(100).optional(),
  vatNumber: z.string().max(100).optional(),
  certificateJurisdiction: z.string().max(100).optional(),
  certificateNumber: z.string().max(100).optional(),
  certificateIssued: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  references: z.string().max(1000).optional(),
  supplierName: z.string().max(150).optional(),
  supplierContact: z.string().max(254).optional(),
  supplierRelationship: z.string().max(200).optional(),
  supplierNotes: z.string().max(1000).optional(),
  consent: z.literal(true),
});
export const tokenHash = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");
export async function submit(
  shopId: string,
  input: unknown,
  document?: {
    objectKey: string;
    name: string;
    expiresAt?: Date;
    mimeType: string;
    sizeBytes: number;
    checksum: string;
    scanStatus: string;
  },
) {
  const data = applicationSchema.parse(input);
  const token = randomToken();
  return db.$transaction(async (tx) => {
    const application = await tx.application.create({
      data: {
        shopId,
        reference: "WG-" + randomBytes(6).toString("hex").toUpperCase(),
        business: data.business,
        country: data.country,
        email: data.email.toLowerCase(),
        payload: data,
      },
    });
    if (document)
      await tx.document.create({
        data: {
          applicationId: application.id,
          objectKey: document.objectKey,
          mimeType: document.mimeType,
          sizeBytes: document.sizeBytes,
          checksum: document.checksum,
          scanStatus: document.scanStatus,
          jurisdiction: data.certificateJurisdiction,
          certificateNumber: data.certificateNumber,
          issuedAt: data.certificateIssued
            ? new Date(data.certificateIssued)
            : undefined,
          name: document.name,
          expiresAt: document.expiresAt,
        },
      });
    await tx.token.create({
      data: {
        shopId,
        digest: tokenHash(token),
        purpose: "verify",
        payload: { applicationId: application.id },
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    await tx.outbox.create({
      data: {
        shopId,
        kind: "verify-email",
        key: application.id + ":verify",
        payload: { email: data.email, token },
      },
    });
    await tx.auditEvent.create({
      data: {
        shopId,
        actor: "applicant",
        action: "application.submitted",
        entity: application.id,
      },
    });
    return application;
  });
}
export async function verify(token: string) {
  return db.$transaction(async (tx) => {
    const row = await tx.token.findUnique({
      where: { digest: tokenHash(token) },
    });
    if (
      !row ||
      row.purpose !== "verify" ||
      row.used ||
      row.expiresAt < new Date()
    )
      return false;
    const claim = await tx.token.updateMany({
      where: { id: row.id, used: false },
      data: { used: true },
    });
    if (!claim.count) return false;
    const p = z.object({ applicationId: z.string() }).parse(row.payload);
    await tx.application.updateMany({
      where: { id: p.applicationId, shopId: row.shopId },
      data: { emailVerified: true },
    });
    return true;
  });
}
export async function decide(
  shopId: string,
  id: string,
  actor: string,
  outcome: "Approved" | "Rejected" | "Information requested",
  settings: Record<string, string>,
) {
  return db.$transaction(async (tx) => {
    const app = await tx.application.findFirst({
      where: { id, shopId },
      include: { shop: { select: { domain: true, settings: true } } },
    });
    if (
      !app ||
      !["Submitted", "Under review", "Information requested"].includes(
        app.status,
      )
    )
      throw new PublicError("Application cannot be decided");
    const policy = z
      .object({
        requireEvidence: z.boolean().default(false),
        requireReferences: z.boolean().default(false),
      })
      .parse(
        (app.shop.settings as { reviewPolicy?: unknown }).reviewPolicy || {},
      );
    let requirements = policy;
    if (outcome === "Approved" && settings.presetId) {
      const preset = await tx.approvalPreset.findFirst({
        where: { id: settings.presetId, shopId, enabled: true },
      });
      if (!preset) throw new PublicError("Approval preset is unavailable");
      const p = presetSettings.parse(preset.settings);
      if (
        ["terms", "catalog", "role", "tax", "shippingEdit"].some(
          (k) => p[k as keyof typeof p] !== settings[k],
        )
      )
        throw new PublicError(
          "Settings differ from the selected preset. Choose a custom decision or reselect the preset.",
        );
      requirements = {
        requireEvidence: policy.requireEvidence || p.requireEvidence,
        requireReferences: policy.requireReferences || p.requireReferences,
      };
      settings.presetVersion = preset.updatedAt.toISOString();
    }
    if (
      outcome === "Approved" &&
      requirements.requireEvidence &&
      !(await tx.document.count({
        where: { applicationId: id, review: "Reviewed" },
      }))
    )
      throw new PublicError("Reviewed evidence is required");
    if (
      outcome === "Approved" &&
      requirements.requireReferences &&
      !(
        (
          app.payload as {
            references?: string;
            supplierName?: string;
            supplierContact?: string;
          }
        ).references?.trim() ||
        ((app.payload as { supplierName?: string }).supplierName?.trim() &&
          (app.payload as { supplierContact?: string }).supplierContact?.trim())
      )
    )
      throw new PublicError("Trade references are required");
    if (
      outcome === "Approved" &&
      (
        await tx.document.findMany({
          where: {
            applicationId: id,
            review: { notIn: ["Rejected", "Superseded"] },
          },
          select: { scanStatus: true },
        })
      ).some((d) => !evidenceUsable(d.scanStatus, app.shop.domain))
    )
      throw new PublicError("All evidence must pass malware scanning");
    if (
      outcome === "Approved" &&
      (await tx.document.count({
        where: {
          applicationId: id,
          review: { notIn: ["Reviewed", "Rejected", "Superseded"] },
        },
      }))
    )
      throw new PublicError("Review all submitted documents first");
    if (
      outcome === "Approved" &&
      (!app.emailVerified ||
        !settings.terms ||
        !settings.catalog ||
        !settings.role ||
        settings.reviewed !== "yes")
    )
      throw new PublicError("Complete verification and review requirements");
    if (
      outcome === "Approved" &&
      settings.tax === "exempt" &&
      !(await tx.document.count({
        where: {
          applicationId: id,
          review: "Reviewed",
          category: {
            in: ["Resale certificate", "VAT registration", "Tax exemption"],
          },
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
      }))
    )
      throw new PublicError("Reviewed tax evidence required for exemption");
    if (
      outcome === "Approved" &&
      (app.payload as { additionalLocations?: unknown[] }).additionalLocations
        ?.length &&
      settings.locationsReviewed !== "yes"
    )
      throw new PublicError("Review additional locations");
    const changed = await tx.application.updateMany({
      where: { id, shopId, status: app.status },
      data: {
        status: outcome === "Approved" ? "Provisioning pending" : outcome,
      },
    });
    if (!changed.count) throw new PublicError("Application changed; reload");
    await tx.decision.create({
      data: { applicationId: id, actor, outcome, settings },
    });
    if (outcome === "Approved") {
      await tx.workflow.upsert({
        where: { applicationId: id },
        create: { applicationId: id },
        update: { state: "PENDING", step: "PREFLIGHT" },
      });
      await tx.outbox.create({
        data: {
          shopId,
          kind: "provision",
          key: id + ":provision:" + Date.now(),
          payload: { applicationId: id },
        },
      });
    }
    let responseToken: string | undefined;
    if (outcome === "Information requested") {
      responseToken = randomToken();
      await tx.token.create({
        data: {
          shopId,
          digest: tokenHash(responseToken),
          purpose: "response",
          payload: { applicationId: id },
          expiresAt: new Date(Date.now() + 7 * 86400000),
        },
      });
    }
    await tx.outbox.create({
      data: {
        shopId,
        kind: "decision-email",
        key: id + ":decision:" + Date.now(),
        payload: {
          email: app.email,
          outcome,
          ...(responseToken ? { token: responseToken } : {}),
        },
      },
    });
    await tx.auditEvent.create({
      data: { shopId, actor, action: "decision." + outcome, entity: id },
    });
  });
}

export async function respond(token: string, body: string) {
  if (body.trim().length < 5 || body.length > 5000) return false;
  return db.$transaction(async (tx) => {
    const row = await tx.token.findUnique({
      where: { digest: tokenHash(token) },
    });
    if (
      !row ||
      row.purpose !== "response" ||
      row.used ||
      row.expiresAt < new Date()
    )
      return false;
    const p = z.object({ applicationId: z.string() }).parse(row.payload);
    const app = await tx.application.findFirst({
      where: {
        id: p.applicationId,
        shopId: row.shopId,
        status: "Information requested",
      },
    });
    if (!app) return false;
    const claimed = await tx.token.updateMany({
      where: { id: row.id, used: false },
      data: { used: true },
    });
    if (!claimed.count) return false;
    await tx.applicationNote.create({
      data: {
        applicationId: app.id,
        actor: "applicant",
        kind: "response",
        body: body.trim(),
      },
    });
    await tx.application.update({
      where: { id: app.id },
      data: { status: "Under review" },
    });
    await tx.auditEvent.create({
      data: {
        shopId: row.shopId,
        actor: "applicant",
        action: "application.response",
        entity: app.id,
      },
    });
    return true;
  });
}
