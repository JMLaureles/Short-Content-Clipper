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
  const footage = page.getByRole("button", { name: /e2e-seed\.mp4 footage/i });
  await expect(footage).toBeVisible();
  await expect(footage.locator("video")).toBeVisible();
  await expect(page.getByText(/footage/i).first()).toBeVisible();
});

test("D4 duplicate creates another clip and keeps undo available", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.getByTestId("timeline-drop-target")).toBeVisible();
  await page.getByTestId("timeline-drop-target").getByText("Seed Clip", { exact: true }).click();
  await page.keyboard.press("Control+d");
  await expect(
    page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)")
  ).toBeEnabled({ timeout: 10_000 });
});

test("D4 Shift-click and right-click preserve the mixed selection", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  const clip = page.locator('[data-selection-id="clip:e2e-clip"]');
  const placement = page.locator('[data-selection-id^="placement:"]').first();
  await clip.click();
  await placement.click({ modifiers: ["Shift"] });
  await expect(clip).toHaveClass(/ring-2/);
  await expect(placement).toHaveClass(/ring-2/);
  await placement.click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Editor commands" })).toBeVisible();
  await expect(clip).toHaveClass(/ring-2/);
  await expect(placement).toHaveClass(/ring-2/);
});

test("D6 Space toggles playback and text-field Space does not", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  const video = page.locator("video").first();
  await video.evaluate((element: HTMLVideoElement) => element.focus());
  await page.keyboard.press("Space");
  await expect(page.getByTitle("Pause")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Assets" }).click();
  const input = page.getByPlaceholder(/search/i);
  await input.focus();
  await page.keyboard.press("Space");
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
});

test("D7 placement start and end trim handles are available on timeline items", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.getByTitle("Trim placement start")).toBeVisible();
  await expect(page.getByTitle("Trim placement end")).toBeVisible();
});

test("D8 clip mute and caption merge/split context actions work", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await page.locator('[data-selection-id="clip:e2e-clip"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mute clip" }).click();
  await expect(page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)")).toBeEnabled();

  await page.locator('[data-selection-id="caption:0"]').click();
  await page.locator('[data-selection-id="caption:0"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "Merge with next caption" }).click();
  await expect(page.locator('[data-selection-id^="caption:"]')).toHaveCount(1);

  await page.locator('[data-selection-id="caption:0"]').click();
  const video = page.locator("video").first();
  await video.evaluate(async (element: HTMLVideoElement) => {
    element.currentTime = 2.5;
    await new Promise<void>((resolve) => element.addEventListener("seeked", () => resolve(), { once: true }));
  });
  await page.locator('[data-selection-id="caption:0"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "Split caption" }).click();
  await expect(page.locator('[data-selection-id^="caption:"]')).toHaveCount(2);
});

test("D11 undo and redo survive reload with the same edited clip count", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await page.locator('[data-selection-id="clip:e2e-clip"]').click();
  const clips = page.locator('[data-selection-id^="clip:"]');
  const baselineCount = await clips.count();
  await page.keyboard.press("Control+d");
  await expect(clips).toHaveCount(baselineCount + 1);
  await expect(page.getByText("Duplicate complete")).toBeVisible();
  await expect(page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)")).toBeEnabled();
  const undoResponse = page.waitForResponse((response) => response.url().includes("/timeline/restore"));
  await page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)").click();
  expect((await undoResponse).ok()).toBeTruthy();
  await expect(clips).toHaveCount(baselineCount);
  await page.getByTitle("Redo edit (Ctrl/Cmd+Shift+Z or Ctrl+Y)").click();
  await expect(clips).toHaveCount(baselineCount + 1);
  await page.reload();
  await page.getByText("V2.1 Browser Seed").click();
  await expect(page.locator('[data-selection-id^="clip:"]')).toHaveCount(baselineCount + 1);
});

test("E5 visual and combined analysis modes stay disabled until the pipeline is ready", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await page.getByRole("button", { name: /output/i }).click();
  await expect(page.getByRole("option", { name: /Visual \(available after E5\)/ })).toBeDisabled();
  await expect(page.getByRole("option", { name: /Combined \(available after E5\)/ })).toBeDisabled();
});

test("D2 deleting an asset resets stale editor history after confirmation", async ({ page }) => {
  await page.goto("/");
  await page.getByText("V2.1 Browser Seed").click();
  await page.locator('[data-selection-id^="clip:"]').first().click();
  await page.keyboard.press("Control+d");
  await expect(page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)")).toBeEnabled();
  await page.getByRole("button", { name: "Assets" }).click();
  await page.getByRole("button", { name: /e2e-seed\.mp4 footage/i }).click();
  page.once("dialog", (dialog) => dialog.accept());
  const deleted = page.waitForResponse((response) =>
    response.url().includes("/assets/") && response.request().method() === "DELETE"
  );
  await page.getByRole("button", { name: "Delete e2e-seed.mp4" }).click();
  await expect((await deleted).ok()).toBeTruthy();
  await expect(page.getByRole("button", { name: /e2e-seed\.mp4 footage/i })).toHaveCount(0);
  await expect(page.getByTitle("Undo last clip or caption edit (Ctrl/Cmd+Z)")).toBeDisabled();
});
