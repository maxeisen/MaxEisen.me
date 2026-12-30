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

test("threadcount's sample tells a story, and its picture leaves the name out until asked", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/experiments/threadcount");
	await page.getByRole("button", { name: "Try it with sample data" }).click();
	await expect(page.getByText("Sample data: these people and messages are made up.")).toBeVisible();
	await expect(page.getByRole("heading", { name: "Where it started" })).toBeVisible();
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow).toBeLessThanOrEqual(0);

	await page.getByRole("button", { name: "Share “Where it started”" }).click();
	await expect(page.getByRole("dialog")).toBeVisible();
	await expect(page.getByLabel("Show their name")).not.toBeChecked();
	await expect(page.getByLabel("Show words from your messages")).not.toBeChecked();
	const download = page.waitForEvent("download");
	await page.getByRole("button", { name: "Save picture" }).click();
	expect((await download).suggestedFilename()).toBe("threadcount-first.png");
	await page.getByRole("button", { name: "Close" }).click();
	await expect(page.getByRole("dialog")).toBeHidden();

	// Play it through to the end, which leads on to the quiz.
	await page.getByRole("button", { name: "Play the story" }).click();
	const story = page.getByRole("dialog", { name: "Your story" });
	// Light text on the dark card: the site's own p colour must not win.
	await expect(story.locator(".big")).toHaveCSS("color", "rgb(244, 239, 230)");
	const go = story.getByRole("button", { name: "Next" });
	while (await go.isVisible()) await go.click();
	await story.getByRole("button", { name: "Play “Who said it?”" }).click();
	const quiz = page.getByRole("dialog", { name: "Who said it?" });
	await quiz.getByRole("button", { name: "Start" }).click();
	for (let i = 0; i < 8; i++) {
		await quiz.locator(".choices button").first().click();
		await expect(quiz.getByRole("status")).toContainText(/Right|Nope/);
		await quiz.getByRole("button", { name: /Next|See your score/ }).click();
	}
	await expect(quiz.getByText(/\d out of 8/)).toBeVisible();
	await quiz.getByRole("button", { name: "Done" }).click();

	await page.getByRole("button", { name: "Use my own messages" }).click();
	await expect(page.getByRole("button", { name: "Choose files" })).toBeVisible();
});

test("threadcount shows a whole conversation, holds its place while scrolling, and searches it", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/experiments/threadcount?demo");
	await page.getByRole("button", { name: "Read the conversation" }).first().click();
	const talk = page.getByRole("dialog", { name: /^Conversation with/ });
	const list = talk.getByRole("region", { name: "Messages" });
	await expect(list.locator("li").first()).toBeVisible();

	// Scrolling up adds older messages without moving the ones on screen.
	const before = Number(await list.locator("li").first().getAttribute("data-i"));
	const held = await list.evaluate(async (el) => {
		el.scrollTop = 700;
		const mid = () => [...el.querySelectorAll("li")].find((li) => li.getBoundingClientRect().top > 300);
		const row = mid();
		const i = row.dataset.i;
		const top = row.getBoundingClientRect().top;
		await new Promise((r) => setTimeout(r, 300));
		return Math.abs(el.querySelector(`[data-i="${i}"]`).getBoundingClientRect().top - top);
	});
	expect(held).toBeLessThan(2);
	expect(Number(await list.locator("li").first().getAttribute("data-i"))).toBeLessThan(before);
	expect(await list.locator("li").count()).toBeLessThanOrEqual(320);

	await talk.getByRole("button", { name: "First" }).click();
	await expect(list.locator('[data-i="0"]')).toBeInViewport();
	await talk.getByRole("searchbox").fill("goblin hour");
	await expect(talk.getByRole("status")).toHaveText(/^1 of \d+$/);
	await expect(list.locator(".marked mark")).toBeInViewport();
	await expect(talk.getByRole("button", { name: "Latest" })).toBeInViewport({ ratio: 1 });
	await expect(talk.getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 }); // jumping moves the list, not the dialog
	await talk.getByRole("button", { name: "Older match" }).click();
	await expect(talk.getByRole("status")).toHaveText(/^2 of \d+$/);
	await talk.getByRole("button", { name: "Close conversation" }).click();
	await expect(talk).toBeHidden();
});

test("threadcount gives a group chat its awards, with tapbacks in the conversation", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/experiments/threadcount?demo");
	await page.getByRole("button", { name: "Play the awards" }).click();
	const awards = page.getByRole("dialog", { name: "Group chats" });
	await awards.getByRole("button", { name: "Next" }).click();
	await awards.getByRole("button", { name: "Next" }).click();
	await expect(awards.getByText("The Main Character")).toBeVisible();
	await expect(awards.locator(".big")).toHaveText("Maya Okafor");
	await awards.getByRole("button", { name: "Share" }).click();
	await expect(page.getByLabel("Show names")).not.toBeChecked();
	await page.getByRole("button", { name: "Close", exact: true }).click();
	await awards.getByRole("button", { name: "Close story" }).click();

	await page.getByRole("button", { name: "Read the conversation" }).nth(1).click();
	const talk = page.getByRole("dialog", { name: "Conversation with Saturday Crew" });
	await expect(talk.getByText(/messages, 5 people$/)).toBeVisible();
	await expect(talk.locator(".sender").first()).toBeAttached();
	const taps = talk.getByRole("button", { name: /^Tapbacks:/ }).last();
	await taps.click();
	await expect(taps).toHaveAttribute("aria-expanded", "true");
	await talk.getByRole("button", { name: "Close conversation" }).click();
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow).toBeLessThanOrEqual(0);
});
