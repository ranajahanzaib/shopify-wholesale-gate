import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { adminContext } from "../services/tenant.server";
export async function action({ request, params }: ActionFunctionArgs) {
  const { shop, actor } = await adminContext(request, "owner");
  const record = await db.privacyRequest.findFirst({
    where: { id: params.id, shopId: shop.id },
  });
  if (!record?.email)
    throw new Response("Customer identity unavailable", { status: 404 });
  const applications = await db.application.findMany({
    where: { shopId: shop.id, email: record.email },
    select: {
      reference: true,
      business: true,
      country: true,
      email: true,
      payload: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      documents: {
        select: {
          name: true,
          mimeType: true,
          category: true,
          jurisdiction: true,
          certificateNumber: true,
          issuedAt: true,
          expiresAt: true,
          review: true,
          createdAt: true,
        },
      },
      notes: { select: { kind: true, body: true, createdAt: true } },
      decisions: { select: { outcome: true, createdAt: true } },
    },
  });
  await db.$transaction([
    db.privacyRequest.update({
      where: { id: record.id },
      data: { preparedAt: new Date() },
    }),
    db.auditEvent.create({
      data: {
        shopId: shop.id,
        actor,
        action: "privacy.export.prepared",
        entity: record.id,
      },
    }),
  ]);
  return new Response(
    JSON.stringify({ requestId: record.requestId, applications }, null, 2),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": "attachment; filename=customer-data.json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
