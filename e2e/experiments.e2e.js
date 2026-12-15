import { test, expect } from "@playwright/test";

// Structural smoke only: runs against `vite preview` with no functions, so
// xrayder's reading can't be exercised here (see netlify/functions/_tests/
// xrayder.test.js for the function and lib/*.test.js for the page logic).

test("the experiments catalog lists xrayder", async ({ page }) => {
	await page.goto("/experiments");
	await expect(page).toHaveTitle("Experiments — Max Eisen");
	await expect(page.getByRole("heading", { level: 1, name: "Experiments" })).toBeVisible();
	await expect(page.locator('a[href="/experiments/xrayder"]')).toBeVisible();
});

test("xrayder asks for the password before it can read, and leaves the camera off", async ({ page }) => {
	await page.goto("/experiments/xrayder");
	await expect(page.getByRole("heading", { level: 1, name: "xrayder" })).toBeVisible();
	await expect(page.getByLabel("Password")).toBeVisible();
	await expect(page.getByRole("button", { name: "Turn on camera" })).toBeVisible();
	await expect(page.locator("video")).toHaveCount(0);
});

test("xrayder fits a phone", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/experiments/xrayder");
	await expect(page.getByRole("heading", { level: 1, name: "xrayder" })).toBeVisible();
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow).toBeLessThanOrEqual(0);
});
