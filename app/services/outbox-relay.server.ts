import db from "../db.server";

// Re-publish stale claims after a crash between the database claim and queue send.
const publishClaimMs = 5 * 60_000;

export async function publishPending(
  send: (id: string) => Promise<unknown>,
  shopId?: string,
) {
  const stale = new Date(Date.now() - publishClaimMs);
  const available = {
    ...(shopId ? { shopId } : {}),
    delivered: false,
    attempts: { lt: 6 },
    AND: [
      { OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }] },
      { OR: [{ queuedAt: null }, { queuedAt: { lte: stale } }] },
    ],
  };
  const pending = await db.outbox.findMany({
    where: available,
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { id: true },
  });
  for (const event of pending) {
    const queuedAt = new Date();
    const claim = await db.outbox.updateMany({
      where: { id: event.id, ...available },
      data: { queuedAt },
    });
    if (!claim.count) continue;
    try {
      await send(event.id);
    } catch (error) {
      await db.outbox.updateMany({
        where: { id: event.id, queuedAt },
        data: { queuedAt: null },
      });
      throw error;
    }
  }
}
