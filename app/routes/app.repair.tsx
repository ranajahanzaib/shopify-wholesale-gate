import { type ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { reconcile } from "../services/provision.server";
import { adminContext } from "../services/tenant.server";
export async function action({ request }: ActionFunctionArgs) {
  const { shop, actor } = await adminContext(request, "decide");
  const f = await request.formData(),
    id = String(f.get("id") || "");
  if (f.get("intent") === "reconcile")
    return { ok: await reconcile(id, shop.id, actor) };
  await db.$transaction(async (tx) => {
    const w = await tx.workflow.findFirst({
      where: {
        id,
        step: "PREFLIGHT",
        state: "REPAIR_REQUIRED",
        application: { shopId: shop.id },
      },
    });
    if (!w)
      throw new Response("Manual reconciliation required", { status: 409 });
    const claim = await tx.workflow.updateMany({
      where: { id, step: "PREFLIGHT", state: "REPAIR_REQUIRED" },
      data: { state: "PENDING" },
    });
    if (!claim.count) throw new Response("Workflow changed", { status: 409 });
    await tx.application.update({
      where: { id: w.applicationId },
      data: { status: "Provisioning pending" },
    });
    await tx.outbox.create({
      data: {
        shopId: shop.id,
        kind: "provision",
        key: id + ":retry:" + Date.now(),
        payload: { applicationId: w.applicationId },
      },
    });
    await tx.auditEvent.create({
      data: {
        shopId: shop.id,
        actor,
        action: "provisioning.retry",
        entity: id,
      },
    });
  });
  return { ok: true };
}
