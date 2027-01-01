import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import db from "../../app/db.server";
import { decide, submit } from "../../app/services/workflow.server";
describe.skipIf(!process.env.RUN_DB_TESTS)("persistent workflow", () => {
  it("isolates tenants and prevents repeated decisions", async () => {
    const a = await db.shop.create({
      data: { domain: randomUUID() + ".test" },
    });
    const b = await db.shop.create({
      data: { domain: randomUUID() + ".test" },
    });
    try {
      const app = await submit(a.id, {
        business: "Test Supply",
        country: "US",
        firstName: "A",
        lastName: "B",
        email: "a@example.test",
        address: "100 Main Street",
        consent: true,
      });
      expect(
        await db.application.findFirst({ where: { id: app.id, shopId: b.id } }),
      ).toBeNull();
      await expect(
        decide(b.id, app.id, "staff", "Rejected", {}),
      ).rejects.toThrow();
      await decide(a.id, app.id, "staff", "Rejected", {});
      await expect(
        decide(a.id, app.id, "staff", "Rejected", {}),
      ).rejects.toThrow();
    } finally {
      const apps = await db.application.findMany({
        where: { shopId: a.id },
        select: { id: true },
      });
      const ids = apps.map((x) => x.id);
      await db.decision.deleteMany({ where: { applicationId: { in: ids } } });
      await db.application.deleteMany({ where: { shopId: a.id } });
      await db.token.deleteMany({ where: { shopId: a.id } });
      await db.outbox.deleteMany({ where: { shopId: a.id } });
      await db.auditEvent.deleteMany({ where: { shopId: a.id } });
      await db.shop.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    }
  });
});
