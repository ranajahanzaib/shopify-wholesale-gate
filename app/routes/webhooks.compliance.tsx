import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
import { removeEvidence } from "../services/storage.server";
export async function action({ request }: ActionFunctionArgs) {
  const { authenticate } = await import("../shopify.server");
  const { shop, topic, payload } = await authenticate.webhook(request);
  const tenant = await db.shop.findUnique({ where: { domain: shop } });
  if (!tenant) return new Response();
  if (topic === "SHOP_REDACT") {
    const files = await db.document.findMany({
      where: { application: { shopId: tenant.id } },
      select: { objectKey: true },
    });
    for (const file of files) await removeEvidence(file.objectKey);
    await db.$transaction(async (tx) => {
      const apps = await tx.application.findMany({
        where: { shopId: tenant.id },
        select: { id: true },
      });
      const ids = apps.map((a) => a.id);
      await tx.commercialChange.deleteMany({
        where: { applicationId: { in: ids } },
      });
      await tx.companySync.deleteMany({
        where: { applicationId: { in: ids } },
      });
      await tx.applicationNote.deleteMany({
        where: { applicationId: { in: ids } },
      });
      await tx.reapprovalRequest.deleteMany({
        where: { applicationId: { in: ids } },
      });
      await tx.decision.deleteMany({ where: { applicationId: { in: ids } } });
      await tx.document.deleteMany({ where: { applicationId: { in: ids } } });
      await tx.workflow.deleteMany({ where: { applicationId: { in: ids } } });
      await tx.application.deleteMany({ where: { shopId: tenant.id } });
      await tx.token.deleteMany({ where: { shopId: tenant.id } });
      await tx.outbox.deleteMany({ where: { shopId: tenant.id } });
      await tx.auditEvent.deleteMany({ where: { shopId: tenant.id } });
      await tx.savedView.deleteMany({ where: { shopId: tenant.id } });
      await tx.rateLimit.deleteMany({ where: { shopId: tenant.id } });
      await tx.merchantUser.deleteMany({ where: { shopId: tenant.id } });
      await tx.approvalPreset.deleteMany({ where: { shopId: tenant.id } });
      await tx.privacyRequest.deleteMany({ where: { shopId: tenant.id } });
      await tx.session.deleteMany({ where: { shop } });
      await tx.shop.delete({ where: { id: tenant.id } });
    });
  } else if (topic === "CUSTOMERS_REDACT") {
    const email = String(
      (payload as { customer?: { email?: string } }).customer?.email || "",
    ).toLowerCase();
    if (email) {
      const files = await db.document.findMany({
        where: { application: { shopId: tenant.id, email } },
        select: { objectKey: true },
      });
      for (const file of files) await removeEvidence(file.objectKey);
    }
    if (email)
      await db.$transaction(async (tx) => {
        await tx.privacyRequest.deleteMany({
          where: { shopId: tenant.id, email },
        });
        const apps = await tx.application.findMany({
          where: { shopId: tenant.id, email },
          select: { id: true },
        });
        const ids = apps.map((a) => a.id);
        const changes = await tx.commercialChange.findMany({
          where: { applicationId: { in: ids } },
          select: { id: true },
        });
        await tx.outbox.deleteMany({
          where: {
            shopId: tenant.id,
            key: { in: changes.map((c) => "commercial:" + c.id) },
          },
        });
        await tx.commercialChange.deleteMany({
          where: { applicationId: { in: ids } },
        });
        await tx.companySync.deleteMany({
          where: { applicationId: { in: ids } },
        });
        await tx.applicationNote.deleteMany({
          where: { applicationId: { in: ids } },
        });
        await tx.reapprovalRequest.deleteMany({
          where: { applicationId: { in: ids } },
        });
        await tx.decision.deleteMany({ where: { applicationId: { in: ids } } });
        await tx.document.deleteMany({ where: { applicationId: { in: ids } } });
        await tx.workflow.deleteMany({ where: { applicationId: { in: ids } } });
        await tx.token.deleteMany({
          where: {
            shopId: tenant.id,
            OR: ids.map((id) => ({
              payload: { path: ["applicationId"], equals: id },
            })),
          },
        });
        await tx.outbox.deleteMany({
          where: {
            shopId: tenant.id,
            OR: [
              { payload: { path: ["email"], equals: email } },
              ...ids.map((id) => ({
                payload: { path: ["applicationId"], equals: id },
              })),
            ],
          },
        });
        await tx.application.deleteMany({
          where: { id: { in: ids }, shopId: tenant.id },
        });
      });
  } else if (topic === "CUSTOMERS_DATA_REQUEST") {
    const body = payload as {
      customer?: { email?: string };
      data_request?: { id?: string | number };
    };
    const requestId = String(
      body.data_request?.id ||
        request.headers.get("X-Shopify-Webhook-Id") ||
        "",
    ).slice(0, 200);
    if (!requestId)
      return new Response("Missing request identifier", { status: 400 });
    const email =
      body.customer?.email?.trim().toLowerCase().slice(0, 254) || null;
    await db.privacyRequest.upsert({
      where: { shopId_requestId: { shopId: tenant.id, requestId } },
      create: { shopId: tenant.id, requestId, email },
      update: {},
    });
  }
  return new Response();
}
