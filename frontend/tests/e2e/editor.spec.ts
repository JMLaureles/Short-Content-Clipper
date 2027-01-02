import { expect, test } from "@playwright/test";

test("opens the seeded project and sees the timeline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("V2.1 Browser Seed")).toBeVisible();
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.getByTestId("timeline-drop-target")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Seed Clip" })).toBeVisible();
});
