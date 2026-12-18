import { test, expect } from "@playwright/test";

// Structural smoke only: runs against `vite preview` with no functions, so
// reading can't be exercised here (see netlify/functions/_tests/ for the
// functions, and the *.test.js beside the components for the page logic).

test("the experiments catalog lists xrayder and lipray", async ({ page }) => {
	await page.goto("/experiments");
	await expect(page).toHaveTitle("Experiments — Max Eisen");
	await expect(page.getByRole("heading", { level: 1, name: "Experiments" })).toBeVisible();
	await expect(page.locator('a[href="/experiments/xrayder"]')).toBeVisible();
	await expect(page.locator('a[href="/experiments/lipray"]')).toBeVisible();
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

test("lipray asks for the password before it can read, and leaves the camera off", async ({ page }) => {
	await page.goto("/experiments/lipray");
	await expect(page).toHaveTitle("lipray — Experiments — Max Eisen");
	await expect(page.getByRole("heading", { level: 1, name: "lipray" })).toBeVisible();
	await expect(page.getByLabel("Password")).toBeVisible();
	await expect(page.getByRole("button", { name: "Turn on camera" })).toBeVisible();
	await expect(page.locator("video")).toHaveCount(0);
});

test("threadcount is listed and waits for a file, without reading anything", async ({ page }) => {
	await page.goto("/experiments");
	await expect(page.locator('a[href="/experiments/threadcount"]')).toBeVisible();
	await page.goto("/experiments/threadcount");
	await expect(page).toHaveTitle("threadcount — Experiments — Max Eisen");
	await expect(page.getByRole("heading", { level: 1, name: "threadcount" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Choose files" })).toBeVisible();
	await expect(page.getByText("~/Library/Messages", { exact: true })).toBeVisible();
});

test("threadcount fits a phone", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/experiments/threadcount");
	await expect(page.getByRole("heading", { level: 1, name: "threadcount" })).toBeVisible();
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow).toBeLessThanOrEqual(0);
});
