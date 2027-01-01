import { expect, test } from "@playwright/test";
test("overview and queue are navigable", async ({ page }) => {
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page
    .getByRole("link", { name: "Applications", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Applications", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Business search").fill("Cedar");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByText("Cedar & Coast Supply").first()).toBeVisible();
});
