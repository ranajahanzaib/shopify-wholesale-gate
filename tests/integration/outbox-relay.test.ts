import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import db from "../../app/db.server";
import { publishPending } from "../../app/services/outbox-relay.server";

describe.skipIf(!process.env.RUN_DB_TESTS)("outbox publishing", () => {
  it("claims once across concurrent relays and recovers failed or stale claims", async () => {
    const shop = await db.shop.create({
      data: { domain: randomUUID() + ".test" },
    });
    try {
      const event = await db.outbox.create({
        data: { shopId: shop.id, kind: "test", key: randomUUID(), payload: {} },
      });
      const send = vi.fn(async () => {});
      await Promise.all([
        publishPending(send, shop.id),
        publishPending(send, shop.id),
      ]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(event.id);

      await db.outbox.update({
        where: { id: event.id },
        data: { queuedAt: new Date(0) },
      });
      await expect(
        publishPending(async () => {
          throw new Error("Queue unavailable");
        }, shop.id),
      ).rejects.toThrow();
      expect(
        (await db.outbox.findUniqueOrThrow({ where: { id: event.id } }))
          .queuedAt,
      ).toBeNull();
      await publishPending(send, shop.id);
      expect(send).toHaveBeenCalledTimes(2);
    } finally {
      await db.outbox.deleteMany({ where: { shopId: shop.id } });
      await db.shop.delete({ where: { id: shop.id } });
    }
  });
});
