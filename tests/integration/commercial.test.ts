import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import db from "../../app/db.server";
import {
  applyChange,
  companySnapshot,
  proposeChange,
  reviewChange,
} from "../../app/services/companies.server";
import { provision } from "../../app/services/provision.server";
import { decide, submit } from "../../app/services/workflow.server";

describe.skipIf(
  !process.env.RUN_DB_TESTS || process.env.WHOLESALE_DEMO !== "true",
)("commercial revisions", () => {
  it("verifies approved changes and refuses stale proposals", async () => {
    const shop = await db.shop.upsert({
      where: { domain: "demo.invalid" },
      create: { domain: "demo.invalid" },
      update: {},
    });
    const app = await submit(shop.id, {
      business: "Revision " + randomUUID(),
      country: "US",
      firstName: "A",
      lastName: "B",
      email: "revision@example.test",
      address: "100 Main Street",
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
      await provision(app.id);
      const initial = await companySnapshot(app.id, shop.id);
      const location = initial.locations[0];
      const change = await proposeChange(
        shop.id,
        app.id,
        "demo-owner",
        location.id,
        {
          terms: "demo:net60",
          shippingEdit: false,
          checkoutToDraft: true,
          taxExempt: false,
        },
        "Finance review",
      );
      await reviewChange(shop.id, change.id, "demo-owner", [], true);
      await Promise.all([
        applyChange(change.id, shop.id),
        applyChange(change.id, shop.id),
      ]);
      expect(
        (
          await db.commercialChange.findUniqueOrThrow({
            where: { id: change.id },
          })
        ).state,
      ).toBe("Complete");
      expect((await companySnapshot(app.id, shop.id)).locations[0].terms).toBe(
        "demo:net60",
      );
      const stale = await proposeChange(
        shop.id,
        app.id,
        "demo-owner",
        location.id,
        {
          terms: "demo:net30",
          shippingEdit: false,
          checkoutToDraft: true,
          taxExempt: false,
        },
        "New terms review",
      );
      await db.application.update({
        where: { id: app.id },
        data: { business: "Changed elsewhere" },
      });
      await expect(
        reviewChange(shop.id, stale.id, "demo-owner", [], true),
      ).rejects.toThrow();
    } finally {
      await db.commercialChange.deleteMany({
        where: { applicationId: app.id },
      });
      await db.companySync.deleteMany({ where: { applicationId: app.id } });
      await db.decision.deleteMany({ where: { applicationId: app.id } });
      await db.workflow.deleteMany({ where: { applicationId: app.id } });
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
            { key: { contains: app.id } },
            { payload: { path: ["applicationId"], equals: app.id } },
            { payload: { path: ["email"], equals: "revision@example.test" } },
          ],
        },
      });
      await db.auditEvent.deleteMany({
        where: { shopId: shop.id, entity: app.id },
      });
    }
  });
});
