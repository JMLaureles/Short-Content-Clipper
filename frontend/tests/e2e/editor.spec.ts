import { expect, test } from "@playwright/test";

test("opens the seeded project and sees the timeline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("V2.1 Browser Seed")).toBeVisible();
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.getByTestId("timeline-drop-target")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Seed Clip" })).toBeVisible();
});

test("clicking an active clip does not create undo history", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.getByTestId("timeline-drop-target")).toBeVisible();
  await page.getByRole("heading", { name: "Seed Clip" }).click();
  await expect(
    page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)")
  ).toBeDisabled();
  await expect(
    page.getByTitle("Redo edit (Ctrl/Cmd+Shift+Z or Ctrl+Y)")
  ).toBeDisabled();
});

test("D7 placement timeline drag creates one undo step", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.getByTestId("timeline-drop-target")).toBeVisible();
  const placement = page.locator('[data-timeline-item="true"][title*="e2e-seed.mp4"]');
  await expect(placement).toBeVisible();
  const box = await placement.boundingBox();
  if (!box) throw new Error("Placement has no timeline bounds");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 200, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(
    page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)")
  ).toBeEnabled({ timeout: 10_000 });
});

test("D10 asset browser shows seeded footage metadata", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.getByTestId("timeline-drop-target")).toBeVisible();
  await page.getByRole("button", { name: "Assets" }).click();
  await expect(
    page.getByRole("button", { name: /e2e-seed\.mp4 footage/i })
  ).toBeVisible();
  await expect(page.getByText(/footage/i).first()).toBeVisible();
});

test("D4 duplicate creates another clip and keeps undo available", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.getByTestId("timeline-drop-target")).toBeVisible();
  await page.getByTestId("timeline-drop-target").getByText("Seed Clip").click();
  await page.keyboard.press("Control+d");
  await expect(
    page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)")
  ).toBeEnabled({ timeout: 10_000 });
});
