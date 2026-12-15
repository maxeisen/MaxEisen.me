import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = { data: new Map() };
store.get = async (k) => (store.data.has(k) ? store.data.get(k) : null);
store.set = async (k, v) => { store.data.set(k, v); };
vi.mock("@netlify/blobs", () => ({ getStore: () => store }));

const { default: start, config } = await import("../xrayder.js");
const { default: check, config: checkConfig } = await import("../xrayder-check.js");

const URL_ = "https://x/.netlify/functions/xrayder";
const CHECK_URL = "https://x/.netlify/functions/xrayder-check";
const clip = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]); // "....ftyp"

const TWO_TAPS = JSON.stringify({
	viewpoint: "above",
	taps: [{ where: "middle row", keys: ["h", "g"], pick: "h" }, { where: "top row", keys: ["i", "u"], pick: "i" }],
	confidence: 0.7,
	observation: "two taps",
});

// Answers the OpenAI calls the functions make and records them.
function stubOpenAI({ status = "completed", outputText = TWO_TAPS, createStatus = 200, filename = "clip.mp4" } = {}) {
	const calls = [];
	vi.stubGlobal("fetch", vi.fn(async (input, init = {}) => {
		const url = String(input?.url ?? input);
		const method = init.method || input?.method || "GET";
		calls.push({ url, method, body: init.body });
		const json = (body, code = 200) => new Response(JSON.stringify(body), { status: code, headers: { "content-type": "application/json" } });
		const path = new URL(url).pathname;
		if (path.endsWith("/files") && method === "POST") return json({ id: "file-1", object: "file", filename });
		if (path.endsWith("/files/file-1") && method === "GET") return json({ id: "file-1", object: "file", filename });
		if (path.endsWith("/files/file-1") && method === "DELETE") return json({ id: "file-1", deleted: true });
		if (path.endsWith("/responses") && method === "POST") {
			if (createStatus !== 200) return json({ error: { message: "nope" } }, createStatus);
			return json({ id: "resp_1", object: "response", status: "queued", output: [] });
		}
		if (path.endsWith("/responses/resp_1") && method === "GET") {
			const done = status === "completed";
			return json({
				id: "resp_1",
				object: "response",
				status,
				error: status === "failed" ? { message: "model error" } : null,
				usage: done ? { total_tokens: 9000 } : null,
				output: done ? [{ type: "message", role: "assistant", content: [{ type: "output_text", text: outputText, annotations: [] }] }] : [],
			});
		}
		return json({ error: { message: `unexpected ${method} ${url}` } }, 404);
	}));
	return calls;
}

const guest = { "x-xrayder-password": "guest" };
const owner = { "x-xrayder-password": "owner" };
const post = (headers = {}, body = clip, who = guest) =>
	start(new Request(URL_, { method: "POST", headers: { ...who, "content-type": "video/mp4", ...headers }, body }));
const poll = (q = "id=resp_1&file=file-1") => check(new Request(`${CHECK_URL}?${q}`, { headers: guest }));
const deleted = (calls) => calls.some((c) => c.method === "DELETE" && c.url.endsWith("/files/file-1"));
const sentEffort = (calls) => JSON.parse(calls.find((c) => c.url.endsWith("/responses")).body).reasoning.effort;

beforeEach(() => {
	store.data.clear();
	process.env.XRAYDER_PASSWORD = "guest";
	process.env.XRAYDER_OWNER_PASSWORD = "owner";
	process.env.OPENAI_API_KEY = "sk-test";
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const k of ["XRAYDER_PASSWORD", "XRAYDER_OWNER_PASSWORD", "XRAYDER_DAILY_CLIPS"]) delete process.env[k];
});

describe("rate limits", () => {
	it("limits starting reads per IP more tightly than checking on them", () => {
		expect(config.rateLimit).toMatchObject({ action: "rate_limit", windowSize: 60, windowLimit: 40 });
		expect(config.rateLimit.aggregateBy).toContain("ip");
		expect(checkConfig.rateLimit.windowLimit).toBeGreaterThan(config.rateLimit.windowLimit);
	});
});

describe("xrayder (start)", () => {
	it("reports what a password allows on GET, without calling OpenAI", async () => {
		const calls = stubOpenAI();
		const g = await (await start(new Request(URL_, { headers: guest }))).json();
		expect(g).toEqual({ ok: true, role: "guest", maxEffort: "medium", clipsLeft: 200, paused: false });
		const o = await (await start(new Request(URL_, { headers: owner }))).json();
		expect(o).toMatchObject({ role: "owner", maxEffort: "high" });
		expect((await start(new Request(URL_, { headers: { "x-xrayder-password": "no" } }))).status).toBe(401);
		expect(calls).toHaveLength(0);
	});

	it("lets nobody in when no password is configured", async () => {
		delete process.env.XRAYDER_PASSWORD;
		delete process.env.XRAYDER_OWNER_PASSWORD;
		stubOpenAI();
		expect((await post()).status).toBe(401);
		expect((await poll()).status).toBe(401);
	});

	it("rejects types it can't read and empty clips, without spending budget", async () => {
		stubOpenAI();
		expect((await post({ "content-type": "image/png" })).status).toBe(415);
		expect((await post({}, new Uint8Array())).status).toBe(400);
		expect(store.data.size).toBe(0);
	});

	it("starts a background read with an expiring upload, and counts it", async () => {
		const calls = stubOpenAI();
		const res = await post({ "x-xrayder-context": encodeURIComponent("so far"), "x-xrayder-seconds": "3" });
		expect(res.status).toBe(202);
		expect(await res.json()).toEqual({ id: "resp_1", file: "file-1", effort: "medium", clipsLeft: 199 });

		const upload = calls.find((c) => c.url.endsWith("/files") && c.method === "POST").body;
		expect(upload.get("expires_after[anchor]")).toBe("created_at");
		expect(upload.get("expires_after[seconds]")).toBe("3600");

		const req = JSON.parse(calls.find((c) => c.url.endsWith("/responses")).body);
		expect(req).toMatchObject({ model: "gpt-6.3-astra", background: true, store: false });
		expect(req.tools).toEqual([{ type: "video_read", execution: "server" }]);
		const [video, text] = req.input[0].content;
		expect(video).toEqual({ type: "input_video_reference", execution: "server", file_id: "file-1" });
		expect(text.text).toContain('"so far"');
		expect(deleted(calls)).toBe(false);
	});

	it("holds a guest to medium effort and lets the owner run high", async () => {
		let calls = stubOpenAI();
		await post({ "x-xrayder-effort": "high" });
		expect(sentEffort(calls)).toBe("medium");

		calls = stubOpenAI();
		await post({ "x-xrayder-effort": "high" }, clip, owner);
		expect(sentEffort(calls)).toBe("high");

		calls = stubOpenAI();
		await post({ "x-xrayder-effort": "low" });
		expect(sentEffort(calls)).toBe("low");
	});

	it("refuses reads past the daily limit, before touching OpenAI", async () => {
		process.env.XRAYDER_DAILY_CLIPS = "1";
		stubOpenAI();
		expect((await post()).status).toBe(202);
		const calls = stubOpenAI();
		const res = await post();
		expect(res.status).toBe(429);
		expect(await res.json()).toMatchObject({ error: "daily_limit" });
		expect(calls).toHaveLength(0);
	});

	it("refuses reads while paused, without spending budget", async () => {
		store.data.set("paused", "1");
		const calls = stubOpenAI();
		const res = await post();
		expect(res.status).toBe(503);
		expect(await res.json()).toEqual({ error: "paused" });
		expect(calls).toHaveLength(0);
		expect([...store.data.keys()]).toEqual(["paused"]);
	});

	it("deletes the clip if the read can't be started", async () => {
		const calls = stubOpenAI({ createStatus: 400 });
		expect((await post()).status).toBe(502);
		expect(deleted(calls)).toBe(true);
	});
});

describe("xrayder-check", () => {
	it("rejects malformed ids", async () => {
		stubOpenAI();
		expect((await poll("id=../../x&file=file-1")).status).toBe(400);
		expect((await poll("id=resp_1&file=nope")).status).toBe(400);
	});

	it("reports a read still running as pending, and keeps the clip", async () => {
		const calls = stubOpenAI({ status: "in_progress" });
		expect(await (await poll()).json()).toEqual({ status: "pending" });
		expect(deleted(calls)).toBe(false);
	});

	it("returns a finished read decoded from its taps, and deletes the clip", async () => {
		const calls = stubOpenAI();
		const res = await poll();
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			status: "done", text: "hi", confidence: 0.7, typing: true, viewpoint: "above", taps: ["h/g→h", "i/u→i"], tokens: 9000,
		});
		expect(deleted(calls)).toBe(true);
	});

	it("reports a failed read and still deletes the clip", async () => {
		const calls = stubOpenAI({ status: "failed" });
		const res = await poll();
		expect(res.status).toBe(502);
		expect((await res.json()).detail).toMatch(/failed: model error/);
		expect(deleted(calls)).toBe(true);
	});

	it("won't delete a file xrayder didn't upload", async () => {
		const calls = stubOpenAI({ filename: "training-data.jsonl" });
		await poll();
		expect(deleted(calls)).toBe(false);
	});
});
