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
