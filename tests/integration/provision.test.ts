import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import db from "../../app/db.server";
import { provision } from "../../app/services/provision.server";
import { decide, submit } from "../../app/services/workflow.server";
describe.skipIf(
  !process.env.RUN_DB_TESTS || process.env.WHOLESALE_DEMO !== "true",
)("demo provisioning", () => {
  it("claims an approved workflow once and verifies the simulated account", async () => {
    const shop = await db.shop.create({
      data: { domain: randomUUID() + ".test" },
    });
    const app = await submit(shop.id, {
      business: "Test " + randomUUID(),
      country: "US",
      firstName: "A",
      lastName: "B",
      email: "test@example.test",
      address: "100 Market Street",
      consent: true,
    });
    try {
      await db.application.update({
        where: { id: app.id },
        data: { emailVerified: true },
      });
      await decide(shop.id, app.id, "demo-owner", "Approved", {
        terms: "demo:net30",
        catalog: "demo:catalog",
        role: "Ordering only",
        reviewed: "yes",
      });
      await Promise.all([provision(app.id), provision(app.id)]);
      const result = await db.application.findUniqueOrThrow({
        where: { id: app.id },
        include: { workflow: true },
      });
      expect(result.status).toBe("Active");
      expect(result.workflow?.attempts).toBe(1);
    } finally {
      await db.decision.deleteMany({ where: { applicationId: app.id } });
      await db.workflow.deleteMany({ where: { applicationId: app.id } });
      await db.companySync.deleteMany({ where: { applicationId: app.id } });
      await db.application.delete({ where: { id: app.id } });
      await db.token.deleteMany({
        where: {
          shopId: shop.id,
          payload: { path: ["applicationId"], equals: app.id },
        },
      });
      await db.outbox.deleteMany({
        where: {
          shopId: shop.id,
          OR: [
            { key: { startsWith: app.id + ":" } },
            { payload: { path: ["applicationId"], equals: app.id } },
          ],
        },
      });
      await db.auditEvent.deleteMany({
        where: { shopId: shop.id, entity: app.id },
      });
      await db.shop.delete({ where: { id: shop.id } });
    }
  });
});
