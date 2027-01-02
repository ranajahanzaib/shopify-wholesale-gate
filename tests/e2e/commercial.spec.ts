import { expect, test } from "@playwright/test";
import "dotenv/config";
import { randomUUID } from "node:crypto";
import db from "../../app/db.server";
import { applyChange } from "../../app/services/companies.server";
import { checkExpiry } from "../../app/services/expiry.server";
import { provision } from "../../app/services/provision.server";
import {
  removeEvidence,
  storeEvidence,
} from "../../app/services/storage.server";
import { decide, submit } from "../../app/services/workflow.server";

test("review a commercial change and resolve expired evidence", async ({
  page,
}) => {
  const shop = await db.shop.findUniqueOrThrow({
    where: { domain: "demo.invalid" },
  });
  const app = await submit(shop.id, {
    business: "Revision " + randomUUID(),
    country: "US",
    firstName: "A",
    lastName: "B",
    email: "revision-browser@example.test",
    address: "100 Main Street",
    consent: true,
  });
  const keys: string[] = [];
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
    await page.goto("/app/companies/" + app.id);
    await page.getByLabel("Payment terms").selectOption("demo:net60");
    await page
      .getByLabel("Reason for proposed change")
      .fill("Finance approved review request");
    await page.getByRole("button", { name: "Propose change" }).click();
    await page.getByRole("button", { name: "Approve change" }).click();
    await expect
      .poll(
        async () =>
          (
            await db.commercialChange.findFirstOrThrow({
              where: { applicationId: app.id },
            })
          ).state,
      )
      .not.toBe("Proposed");
    const change = await db.commercialChange.findFirstOrThrow({
      where: { applicationId: app.id },
    });
    await applyChange(change.id, shop.id);
    await expect
      .poll(
        async () =>
          (
            await db.commercialChange.findUniqueOrThrow({
              where: { id: change.id },
            })
          ).state,
      )
      .toBe("Complete");
    await page.goto("/app/companies/" + app.id);
    await expect(page.getByText("Terms · Net 60")).toBeVisible();
    const file = new File(
      ["%PDF-1.7 fictional test document"],
      "certificate.pdf",
      { type: "application/pdf" },
    );
    for (const offset of [-1, 30]) {
      const evidence = await storeEvidence(file, shop.id);
      keys.push(evidence.objectKey);
      await db.document.create({
        data: {
          ...evidence,
          applicationId: app.id,
          name: "Certificate",
          review: "Reviewed",
          expiresAt: new Date(Date.now() + offset * 86400000),
        },
      });
    }
    await checkExpiry();
    await page.goto("/app/reapproval");
    const row = page
      .getByText(app.business, { exact: true })
      .locator("..")
      .locator("..");
    await row.getByLabel("Review notes").fill("Replacement reviewed");
    await row
      .getByRole("button", { name: "Resolve after reviewing replacement" })
      .click();
    await expect(row.getByText("Resolved", { exact: false })).toBeVisible();
  } finally {
    await db.reapprovalRequest.deleteMany({ where: { applicationId: app.id } });
    await db.commercialChange.deleteMany({ where: { applicationId: app.id } });
    await db.companySync.deleteMany({ where: { applicationId: app.id } });
    await db.document.deleteMany({ where: { applicationId: app.id } });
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
          {
            payload: {
              path: ["email"],
              equals: "revision-browser@example.test",
            },
          },
          { key: { in: keys.map((k) => k) } },
        ],
      },
    });
    await db.auditEvent.deleteMany({
      where: { shopId: shop.id, entity: app.id },
    });
    for (const key of keys) await removeEvidence(key);
  }
});
