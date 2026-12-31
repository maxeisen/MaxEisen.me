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

test("threadcount has its own address and waits for a file, without reading anything", async ({ page }) => {
	await page.goto("/experiments");
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await expect(page.locator('a[href*="threadcount"]')).toHaveCount(0); // not linked from anywhere yet
	await page.goto("/experiments/threadcount?demo"); // its old address
	await expect(page.getByText(/made-up messages/)).toBeVisible();
	expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/threadcount?demo");
	await page.goto("/threadcount");
	await expect(page).toHaveTitle("threadcount — Max Eisen");
	await expect(page.getByRole("heading", { level: 1, name: "threadcount" })).toBeVisible();
	await expect(page.getByRole("heading", { name: "Open your messages" })).toBeVisible();
	await page.getByRole("tab", { name: "This Mac" }).click();
	const picker = page.waitForEvent("filechooser");
	await page.getByRole("button", { name: "Copy location and choose files" }).click();
	expect((await picker).isMultiple()).toBe(true);
});

test("threadcount fits a phone", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/threadcount");
	await expect(page.getByRole("heading", { level: 1, name: "threadcount" })).toBeVisible();
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow).toBeLessThanOrEqual(0);
});

test("threadcount's sample tells a story, and its picture leaves the name out until asked", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/threadcount");
	await page.getByRole("button", { name: "Try it with sample data" }).click();
	await expect(page.getByText(/made-up messages/)).toBeVisible();
	await expect(page.getByRole("tab")).toHaveText(["Overview", "People", "Groups"]);
	await page.getByRole("tab", { name: "People" }).click();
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
	await expect(page.getByRole("dialog")).toHaveCount(0);

	// The dialect card is nothing but words, so its picture always has them.
	await page.getByRole("button", { name: "Share “Your dialect”" }).click();
	await expect(page.getByRole("button", { name: "Save picture" })).toBeEnabled();
	await expect(page.getByLabel("Show their name")).toHaveCount(0); // there's no name in it
	await expect(page.getByLabel("Show words from your messages")).toHaveCount(0);
	await page.getByRole("button", { name: "Close" }).click();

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
	await expect(page.getByRole("dialog")).toHaveCount(0);
	expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe(""); // the page scrolls again

	await page.getByRole("button", { name: "Use my own messages" }).click();
	await expect(page.getByRole("heading", { name: "Open your messages" })).toBeVisible();
});

test("threadcount shows a whole conversation, holds its place while scrolling, and searches it", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/threadcount?demo");
	await page.getByRole("tab", { name: "People" }).click();
	await page.getByRole("button", { name: "Read the conversation" }).click();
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
	await talk.getByRole("button", { name: "Close", exact: true }).click();
	await expect(talk).toBeHidden();
});

test("threadcount gives a group chat its awards, with tapbacks in the conversation", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/threadcount?demo");
	await page.getByRole("tab", { name: "Groups" }).click();
	await page.getByRole("button", { name: "Play the awards" }).click();
	const awards = page.getByRole("dialog", { name: "Group awards" });
	await awards.getByRole("button", { name: "Next" }).click();
	await awards.getByRole("button", { name: "Next" }).click();
	await expect(awards.getByText("The Main Character")).toBeVisible();
	await expect(awards.locator(".big")).toHaveText("Maya Okafor");
	await awards.getByRole("button", { name: "Share" }).click();
	await expect(page.getByLabel("Show names")).not.toBeChecked();
	await page.getByRole("button", { name: "Close", exact: true }).click();
	await awards.getByRole("button", { name: "Close story" }).click();

	await page.getByRole("button", { name: "Read the conversation" }).click();
	const talk = page.getByRole("dialog", { name: "Conversation with Saturday Crew" });
	await expect(talk.getByText(/messages, 5 people$/)).toBeVisible();
	await expect(talk.locator(".sender").first()).toBeAttached();
	const taps = talk.getByRole("button", { name: /^Tapbacks:/ }).last();
	await taps.click();
	await expect(taps).toHaveAttribute("aria-expanded", "true");
	await talk.getByRole("button", { name: "Close", exact: true }).click();
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow).toBeLessThanOrEqual(0);
});

test("threadcount on a phone offers the link and the sample, not a file", async ({ browser }) => {
	const context = await browser.newContext({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", viewport: { width: 390, height: 800 } });
	const page = await context.newPage();
	await page.goto("/threadcount");
	await expect(page.getByRole("button", { name: "Send myself the link" })).toBeVisible();
	await expect(page.getByRole("button", { name: /choose file/ })).toHaveCount(0);
	await page.getByRole("button", { name: "Try it with sample data" }).click();
	await page.getByRole("button", { name: /^Maya Okafor/ }).click(); // from the overview to their story
	await expect(page.getByRole("tab", { name: "People" })).toHaveAttribute("aria-selected", "true");
	await context.close();
});

test("threadcount opens the message behind a card or a quiz answer, and comes back to the quiz", async ({ page }) => {
	await page.goto("/threadcount?demo");
	await page.getByRole("tab", { name: "People" }).click();
	const card = page.locator(".panel", { hasText: "Where it started" });
	const quote = await card.locator("blockquote").textContent();
	await card.getByRole("button", { name: /^See in conversation/ }).click();
	const marked = page.getByRole("dialog", { name: /^Conversation with/ }).locator(".marked");
	await expect(marked).toBeInViewport();
	await expect(marked).toContainText(quote);
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);

	await page.getByRole("button", { name: "Who said it?" }).click();
	const quiz = page.getByRole("dialog", { name: "Who said it?" });
	await quiz.getByRole("button", { name: "Start" }).click();
	await expect(quiz.getByRole("button", { name: "See in conversation" })).toHaveCount(0); // not before guessing
	await quiz.locator(".choices button").first().click();
	const said = await quiz.locator("blockquote").textContent();
	const result = await quiz.getByRole("status").textContent();
	await quiz.getByRole("button", { name: "See in conversation" }).click();
	await expect(marked).toContainText(said);
	await page.getByRole("button", { name: "Back to the quiz" }).click();
	await expect(quiz.getByRole("status")).toHaveText(result);
	await expect(quiz.locator("blockquote")).toHaveText(said);
	await quiz.getByRole("button", { name: "Stop" }).click();

	await page.getByRole("tab", { name: "Groups" }).click();
	const hit = page.locator(".panel", { hasText: "The Greatest Hit" });
	const hitText = await hit.locator("blockquote").textContent();
	await hit.getByRole("button", { name: /^See in conversation/ }).click();
	await expect(marked).toContainText(hitText);
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);

	// A big day opens at its first message.
	const peak = page.locator(".panel", { hasText: "Peak group chat" });
	const [, day] = (await peak.locator(".line").textContent()).match(/biggest day was (\w+ \d+), /);
	await peak.getByRole("button", { name: /^See the biggest day/ }).click();
	const heading = await page.locator("li:has(.marked) h3").textContent();
	expect(heading).toContain(day.split(" ")[1]);
	await expect(marked).toBeInViewport();
});

test("threadcount makes a keepsake to save", async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.goto("/threadcount?demo");
	await page.getByRole("tab", { name: "People" }).click();
	await page.getByRole("button", { name: "Make a keepsake" }).click();
	const keepsake = page.getByRole("dialog", { name: "Keepsake" });
	await expect(keepsake.getByLabel("Title")).toHaveValue("You and Maya Okafor");
	await keepsake.getByLabel("Show their name").uncheck();
	await expect(keepsake.getByLabel("Title")).toHaveValue("The two of us");
	await keepsake.getByRole("button", { name: "Next page" }).click();
	await expect(keepsake.getByRole("img", { name: /^Page 2 of/ })).toBeVisible();
	const download = page.waitForEvent("download");
	await keepsake.getByRole("button", { name: "Save PDF" }).click();
	expect((await download).suggestedFilename()).toBe("threadcount-keepsake.pdf");
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow).toBeLessThanOrEqual(0);
});

test("threadcount goes from a computer to a phone and stays there, and analytics never sees the key", async ({ browser }) => {
	const { sqlite, makeDb, CHAT_SCHEMA, toAppleNs } = await import("../src/components/Experiments/Threadcount/lib/testDb.js");
	test.skip(!sqlite, "needs node:sqlite");
	const { bytes } = makeDb((db) => {
		db.exec(CHAT_SCHEMA);
		db.exec("INSERT INTO handle (ROWID, id, service) VALUES (1, '+14165550101', 'iMessage'); INSERT INTO chat (ROWID, guid) VALUES (1, 'a'); INSERT INTO chat_handle_join VALUES (1, 1)");
		for (let i = 1; i <= 40; i++) {
			db.prepare("INSERT INTO message (ROWID, guid, text, handle_id, date, is_from_me) VALUES (?, ?, ?, 1, ?, ?)").run(i, `m${i}`, `hello number ${i}`, toAppleNs(Date.UTC(2026, 0, i)), i % 2);
			db.prepare("INSERT INTO chat_message_join (chat_id, message_id) VALUES (1, ?)").run(i);
		}
	});
	const held = new Map();
	const server = async (route) => {
		const req = route.request();
		const q = new URL(req.url()).searchParams;
		const [part, parts, method] = [q.get("part"), q.get("parts"), req.method()];
		if (method === "DELETE") held.clear();
		else if (method === "PUT") held.set(part, req.postDataBuffer());
		else if (method === "POST") held.set("parts", Number(parts ?? 0));
		else if (!held.has(part ?? "parts")) return route.fulfill({ status: 404, json: {} });
		else if (part !== null) return route.fulfill({ body: held.get(part), contentType: "application/octet-stream" });
		return route.fulfill({ json: { ok: true, parts: held.get("parts") } });
	};
	const computer = await browser.newContext();
	const mac = await computer.newPage();
	await mac.route("**/threadcount-handoff*", server);
	await mac.goto("/threadcount");
	await mac.locator("input[type=file]").first().setInputFiles({ name: "chat.db", mimeType: "application/octet-stream", buffer: Buffer.from(bytes) });
	await mac.getByRole("button", { name: "Open on my phone" }).click();
	const code = mac.getByRole("dialog", { name: "Open on my phone" });
	await expect(code.getByRole("img", { name: /^QR code/ })).toBeVisible();
	expect(held.size).toBe(2);

	// Nothing here can read a QR code (handoff.test.js checks its link), so
	// the phone opens one made the same way, from the sample.
	const secret = await mac.evaluate(async () => {
		const { send, linkFor } = await import("/src/components/Experiments/Threadcount/lib/handoff.js");
		const { pack } = await import("/src/components/Experiments/Threadcount/lib/pack.js");
		const { makeDemo } = await import("/src/components/Experiments/Threadcount/lib/demo.js");
		const d = makeDemo(Date.now());
		return linkFor(await send(await pack({ data: d.data, direct: d.rows, groups: d.groups, cards: d.cards })));
	});

	const phone = await browser.newContext({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", viewport: { width: 360, height: 800 } });
	const page = await phone.newPage();
	await page.route("**/threadcount-handoff*", server);
	await page.route("**/gtag/js*", (r) => r.fulfill({ contentType: "text/javascript", body: "window.seenByAnalytics = location.href" }));
	const asked = [];
	page.on("request", (r) => asked.push(r.url() + (r.headers().referer ?? "")));
	await page.goto(secret);
	await expect(page.getByRole("button", { name: /^Maya Okafor/ })).toBeVisible();
	const key = new URL(secret).hash.slice("#phone=".length);
	expect(await page.evaluate(() => window.seenByAnalytics)).toMatch(/\/threadcount$/);
	expect(asked.join().replace(secret, "")).not.toContain(key);
	await expect.poll(() => held.size).toBe(0);
	await expect(code.getByText("It's on your phone, and gone from our server.")).toBeVisible();

	// The same code again, in the same tab: it's used, but what's kept here still opens.
	await page.goto(secret);
	await expect(page.getByRole("alert")).toContainText("This code has been used or has expired.");
	expect(page.url()).not.toContain("#");
	await expect(page.getByRole("button", { name: /^Maya Okafor/ })).toBeVisible();

	// And with no code at all.
	await page.goto("/threadcount");
	await page.getByRole("button", { name: /^Maya Okafor/ }).click();
	await expect(page.getByRole("button", { name: "Play the story" })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
	page.on("dialog", (d) => d.accept());
	await page.getByRole("button", { name: "Remove from this phone" }).click();
	await expect(page.getByRole("button", { name: "Send myself the link" })).toBeVisible();
	await page.reload();
	await expect(page.getByRole("button", { name: "Send myself the link" })).toBeVisible();
	await computer.close();
	await phone.close();
});

test("threadcount shows the photos in a dropped Messages folder", async ({ page }, info) => {
	const { sqlite, makeDb, CHAT_SCHEMA, toAppleNs } = await import("../src/components/Experiments/Threadcount/lib/testDb.js");
	const fs = await import("node:fs");
	test.skip(!sqlite, "needs node:sqlite");
	const { bytes } = makeDb((db) => {
		db.exec(CHAT_SCHEMA);
		db.exec("INSERT INTO handle (ROWID, id, service) VALUES (1, '+14165550101', 'iMessage'), (2, '+14165550102', 'iMessage'), (3, '+14165550103', 'iMessage'); INSERT INTO chat (ROWID, guid, display_name) VALUES (1, 'a', 'Crew'); INSERT INTO chat_handle_join VALUES (1, 1), (1, 2), (1, 3)");
		const put = (id, text, from, mine, type = 0, target = null) => {
			db.prepare("INSERT INTO message (ROWID, guid, text, handle_id, date, is_from_me, associated_message_type, associated_message_guid, cache_has_attachments) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, `m${id}`, text, from, toAppleNs(Date.UTC(2026, 0, 1) + id * 60_000), mine, type, target, text ? 0 : 1);
			db.prepare("INSERT INTO chat_message_join (chat_id, message_id) VALUES (1, ?)").run(id);
		};
		put(1, "hello", 1, 0);
		put(2, null, 0, 1);
		for (const n of [1, 2, 3]) put(2 + n, "Loved an image", n, 0, 2000, "p:0/m2");
		put(6, null, 2, 0);
		put(7, null, 3, 0);
		put(8, null, 3, 0);
		const add = db.prepare("INSERT INTO attachment (ROWID, guid, filename, mime_type, transfer_name) VALUES (?, ?, ?, ?, ?)");
		add.run(1, "1", "~/Library/Messages/Attachments/ab/11/G/IMG_1.png", "image/png", "IMG_1.png");
		add.run(2, "2", "~/Library/Messages/Attachments/ab/11/G/IMG_2.png", "image/png", "IMG_2.png");
		add.run(3, "3", "~/Library/Messages/Attachments/ab/11/G/menu.pdf", "application/pdf", "menu.pdf");
		add.run(4, "4", "~/Library/Messages/Attachments/ab/11/G/IMG_3.HEIC", "image/heic", "IMG_3.HEIC");
		db.exec("INSERT INTO message_attachment_join VALUES (2, 1), (6, 2), (7, 3), (8, 4)");
	});
	const dir = info.outputPath("Messages");
	fs.mkdirSync(`${dir}/Attachments/ab/11/G`, { recursive: true });
	fs.writeFileSync(`${dir}/chat.db`, bytes);
	fs.copyFileSync("public/img/threadcount/share.png", `${dir}/Attachments/ab/11/G/IMG_1.png`);
	fs.writeFileSync(`${dir}/Attachments/ab/11/G/menu.pdf`, "%PDF-1.4");
	fs.writeFileSync(`${dir}/Attachments/ab/11/G/IMG_3.HEIC`, "locked", { mode: 0o000 });

	await page.goto("/threadcount");
	await expect(page.getByRole("heading", { name: "Open your messages" })).toBeVisible();
	const talk = page.getByRole("dialog", { name: "Conversation with Crew" });
	const open = async () => {
		await page.getByRole("tab", { name: "Groups" }).click();
		await page.getByRole("button", { name: "Read the conversation" }).click();
	};
	// The database alone: what each was, and how to see them.
	await page.locator("input[type=file]").first().setInputFiles(`${dir}/chat.db`);
	await open();
	await expect(talk.getByText("Photo", { exact: true })).toHaveCount(3);
	await expect(talk.getByText("menu.pdf")).toBeVisible();
	await expect(talk.getByText(/drop the whole Messages folder/)).toBeVisible();

	// The whole folder, dropped as a real one is.
	const cdp = await page.context().newCDPSession(page);
	const data = { items: [], files: [dir], dragOperationsMask: 1 };
	for (const type of ["dragEnter", "dragOver", "drop"]) await cdp.send("Input.dispatchDragEvent", { type, x: 200, y: 200, data });
	await expect(talk).toBeHidden();
	await open();
	const photo = talk.getByRole("button", { name: "Open photo" });
	await expect(photo).toHaveCount(1);
	expect(await photo.locator("img").evaluate(async (img) => (await img.decode(), img.naturalWidth))).toBe(1200);
	await expect(talk.getByText("Not in this folder")).toBeVisible(); // still in iCloud
	await expect(talk.getByText("Your browser wasn't allowed to read it")).toBeVisible();
	await expect(talk.getByText(/Full Disk Access/)).toBeVisible();
	await expect(talk.getByText(/drop the whole Messages folder/)).toHaveCount(0);
	const download = page.waitForEvent("download");
	await talk.getByRole("button", { name: "Save menu.pdf" }).click();
	expect((await download).suggestedFilename()).toBe("menu.pdf");

	await photo.click();
	const viewer = page.getByRole("dialog", { name: "Photo" });
	await expect(viewer.getByRole("img", { name: "Photo" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(viewer).toBeHidden();
	await expect(talk).toBeVisible(); // only the photo closed
	await talk.getByRole("button", { name: "Close", exact: true }).click();

	// The most-reacted message was that photo; a shared picture leaves it out.
	const hit = page.getByRole("listitem").filter({ hasText: "The Greatest Hit" });
	await expect(hit.locator("img")).toBeVisible();
});
