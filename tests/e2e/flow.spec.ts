import { expect, test } from "@playwright/test";
import axe from "axe-core";
test("submit and verify a trade application", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/apply");
  await page.getByLabel("Registered legal name").fill("Browser Test Supply");
  await page
    .getByLabel("Country code (ISO, e.g. US)", { exact: true })
    .fill("US");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("First name").fill("Morgan");
  await page.getByLabel("Last name").fill("Lee");
  await page.getByLabel("Business email").fill("browser@example.test");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Billing address").fill("100 Market Street");
  await page.getByLabel("City", { exact: true }).fill("Austin");
  await page.getByLabel("Postal code", { exact: true }).fill("78701");
  for (let i = 0; i < 4; i++)
    await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("I consent").check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(
    page.getByRole("heading", { name: "Application received" }),
  ).toBeVisible();
  await page.goto("/demo-mail");
  await page
    .getByText("browser@example.test")
    .first()
    .getByRole("link", { name: "Verify email" })
    .click();
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(
    page.getByText("Email verified.", { exact: false }),
  ).toBeVisible();
  await page.goto("/app/applications?q=Browser+Test+Supply");
  await page.getByRole("link", { name: "Browser Test Supply" }).first().click();
  await page
    .getByLabel("Payment terms", { exact: true })
    .selectOption("demo:net30");
  await page.getByLabel("Catalog or B2B market").selectOption("demo:catalog");
  await page.getByLabel("Contact role").selectOption("Ordering only");
  await page.getByLabel("Evidence reviewed").check();
  await page.getByRole("button", { name: "Approve and provision" }).click();
  await expect(page.getByText("Decision recorded.")).toBeVisible();
});
test("overview accessibility", async ({ page }) => {
  await page.goto("/app");
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const a = (window as unknown as { axe: typeof axe }).axe;
    return (
      await a.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      })
    ).violations.map((v) => v.id);
  });
  expect(violations).toEqual([]);
});
