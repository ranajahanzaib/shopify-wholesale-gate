import { z } from "zod";
import db from "../db.server";

export const reminderSchema = z
  .array(z.number().int().min(0).max(365))
  .min(1)
  .max(12);
const defaultDays = [60, 30, 14, 7, 0];
export function reminderDays(settings: unknown) {
  const parsed = reminderSchema.safeParse(
    (settings as { reminderDays?: unknown } | null)?.reminderDays,
  );
  return [
    ...new Set([...(parsed.success ? parsed.data : defaultDays), 0]),
  ].sort((a, b) => a - b);
}
export async function checkExpiry() {
  const now = new Date();
  const limit = new Date(now.getTime() + 365 * 86400000);
  let cursor: string | undefined;
  do {
    const docs = await db.document.findMany({
      where: {
        expiresAt: { not: null, lte: limit },
        review: "Reviewed",
        application: { status: "Active", shop: { installed: true } },
      },
      include: { application: { include: { shop: true } } },
      orderBy: { id: "asc" },
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const doc of docs) {
      if (!doc.expiresAt) continue;
      const shop = doc.application.shop;
      const days = Math.ceil(
        (doc.expiresAt.getTime() - now.getTime()) / 86400000,
      );
      const expired = doc.expiresAt <= now;
      const threshold = expired
        ? 0
        : reminderDays(shop.settings).find((n) => n > 0 && n >= days);
      const state = expired
        ? "Expired"
        : threshold !== undefined
          ? "Expiring soon"
          : "Current";
      const email = z
        .email()
        .safeParse(
          (shop.settings as { notificationEmail?: string }).notificationEmail,
        );
      await db.$transaction(async (tx) => {
        const changed = await tx.document.updateMany({
          where: { id: doc.id, expiryState: { not: state } },
          data: { expiryState: state },
        });
        if (changed.count && expired) {
          await tx.reapprovalRequest.upsert({
            where: { documentId: doc.id },
            create: { applicationId: doc.applicationId, documentId: doc.id },
            update: {},
          });
          await tx.auditEvent.create({
            data: {
              shopId: shop.id,
              actor: "worker",
              action: "certificate.expired",
              entity: doc.id,
            },
          });
        }
        if (threshold !== undefined && email.success) {
          const key =
            doc.id +
            ":expiry:" +
            doc.expiresAt!.toISOString().slice(0, 10) +
            ":" +
            threshold;
          await tx.outbox.upsert({
            where: { key },
            create: {
              shopId: shop.id,
              kind: "expiry-email",
              key,
              payload: { email: email.data, days: threshold },
            },
            update: {},
          });
        }
      });
    }
    cursor = docs.length === 200 ? docs.at(-1)?.id : undefined;
  } while (cursor);
}
