import { z } from "zod";
import db from "../db.server";
import { removeEvidence } from "./storage.server";
export const retentionSchema = z.number().int().min(30).max(3650).nullable();
export async function enforceRetention() {
  const now = new Date();
  await db.token.deleteMany({
    where: { expiresAt: { lt: new Date(now.getTime() - 7 * 86400000) } },
  });
  await db.rateLimit.deleteMany({ where: { expiresAt: { lt: now } } });
  const shops = await db.shop.findMany({
    where: { installed: true },
    select: { id: true, settings: true },
  });
  for (const shop of shops) {
    const days = retentionSchema.safeParse(
      (shop.settings as { retentionDays?: unknown }).retentionDays,
    );
    if (!days.success || days.data === null) continue;
    const apps = await db.application.findMany({
      where: {
        shopId: shop.id,
        status: { in: ["Rejected", "Withdrawn"] },
        updatedAt: { lt: new Date(now.getTime() - days.data * 86400000) },
      },
      include: { documents: true },
      take: 100,
    });
    for (const app of apps) {
      await db.$transaction(
        async (tx) => {
          const lock = await tx.$queryRaw<
            { locked: boolean }[]
          >`SELECT pg_try_advisory_xact_lock(hashtext(${app.id})) AS locked`;
          if (!lock[0].locked) return;
          const current = await tx.application.findFirst({
            where: {
              id: app.id,
              shopId: shop.id,
              status: { in: ["Rejected", "Withdrawn"] },
            },
            include: { documents: true },
          });
          if (!current) return;
          for (const doc of current.documents)
            await removeEvidence(doc.objectKey);
          const ids = [app.id];
          await tx.applicationNote.deleteMany({
            where: { applicationId: { in: ids } },
          });
          await tx.reapprovalRequest.deleteMany({
            where: { applicationId: { in: ids } },
          });
          await tx.commercialChange.deleteMany({
            where: { applicationId: { in: ids } },
          });
          await tx.companySync.deleteMany({
            where: { applicationId: { in: ids } },
          });
          await tx.decision.deleteMany({
            where: { applicationId: { in: ids } },
          });
          await tx.document.deleteMany({ where: { applicationId: app.id } });
          await tx.workflow.deleteMany({ where: { applicationId: app.id } });
          await tx.token.deleteMany({
            where: {
              shopId: shop.id,
              payload: { path: ["applicationId"], equals: app.id },
            },
          });
          await tx.outbox.deleteMany({
            where: {
              shopId: shop.id,
              OR: [
                { key: { startsWith: app.id + ":" } },
                { payload: { path: ["applicationId"], equals: app.id } },
              ],
            },
          });
          await tx.application.delete({ where: { id: app.id } });
          await tx.auditEvent.create({
            data: {
              shopId: shop.id,
              actor: "worker",
              action: "retention.application.deleted",
              entity: app.id,
            },
          });
        },
        { timeout: 60000 },
      );
    }
  }
}
