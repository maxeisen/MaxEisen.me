import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The handlers are shared with xrayder and tested in depth in xrayder.test.js;
// these check what's lipray's own: its env vars, its store, its prompt and
// its parsing.
const stores = new Map();
vi.mock("@netlify/blobs", () => ({
	getStore: ({ name }) => {
		if (!stores.has(name)) {
			const data = new Map();
			stores.set(name, { data, get: async (k) => (data.has(k) ? data.get(k) : null), set: async (k, v) => { data.set(k, v); } });
		}
		return stores.get(name);
	},
}));

const { default: start, config } = await import("../lipray.js");
const { default: check, config: checkConfig } = await import("../lipray-check.js");

const clip = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
const REPLY = JSON.stringify({
	viewpoint: "three-quarter",
	speaking: true,
	words: [{ word: "hello", alternatives: ["yellow"], confidence: 0.4 }, { word: "?" }],
	confidence: 0.35,
	observation: "lips partly hidden",
});

function stubOpenAI() {
	const calls = [];
	vi.stubGlobal("fetch", vi.fn(async (input, init = {}) => {
		const url = String(input?.url ?? input);
		const method = init.method || input?.method || "GET";
		calls.push({ url, method, body: init.body });
		const json = (body) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
		const path = new URL(url).pathname;
		if (path.endsWith("/files") && method === "POST") return json({ id: "file-1", object: "file", filename: "clip.webm" });
		if (path.endsWith("/files/file-1")) return json({ id: "file-1", object: "file", filename: "clip.webm", deleted: true });
		if (path.endsWith("/responses") && method === "POST") return json({ id: "resp_1", object: "response", status: "queued", output: [] });
		if (path.endsWith("/responses/resp_1")) {
			return json({
				id: "resp_1", object: "response", status: "completed", usage: { total_tokens: 5000 },
				output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: REPLY, annotations: [] }] }],
			});
		}
		return new Response("{}", { status: 404 });
	}));
	return calls;
}

const lip = { "x-lipray-password": "lips" };

beforeEach(() => {
	stores.clear();
	process.env.LIPRAY_PASSWORD = "lips";
	process.env.XRAYDER_PASSWORD = "keys";
	process.env.OPENAI_API_KEY = "sk-test";
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const k of ["LIPRAY_PASSWORD", "XRAYDER_PASSWORD", "LIPRAY_DAILY_CLIPS"]) delete process.env[k];
});

describe("lipray", () => {
	it("rate-limits per IP like xrayder", () => {
		expect(config.rateLimit).toMatchObject({ action: "rate_limit", windowLimit: 40 });
		expect(checkConfig.rateLimit.windowLimit).toBeGreaterThan(config.rateLimit.windowLimit);
	});

	it("takes its own password, not xrayder's", async () => {
		stubOpenAI();
		const url = "https://x/.netlify/functions/lipray";
		expect((await start(new Request(url, { headers: lip }))).status).toBe(200);
		expect((await start(new Request(url, { headers: { "x-lipray-password": "keys" } }))).status).toBe(401);
		expect((await start(new Request(url, { headers: { "x-xrayder-password": "lips" } }))).status).toBe(401);
	});

	it("sends the lip-reading prompt and counts against its own budget", async () => {
		process.env.LIPRAY_DAILY_CLIPS = "3";
		const calls = stubOpenAI();
		const res = await start(new Request("https://x/.netlify/functions/lipray", {
			method: "POST",
			headers: { ...lip, "content-type": "video/webm", "x-lipray-context": encodeURIComponent("we met in"), "x-lipray-seconds": "4" },
			body: clip,
		}));
		expect(res.status).toBe(202);
		expect(await res.json()).toMatchObject({ id: "resp_1", clipsLeft: 2 });
		const req = JSON.parse(calls.find((c) => c.url.endsWith("/responses")).body);
		expect(req.instructions).toMatch(/^You are lipray/);
		expect(req.input[0].content[1].text).toContain('"we met in"');
		expect(req.input[0].content[1].text).toContain("about 4 seconds");
		expect([...stores.keys()]).toEqual(["lipray"]);
	});

	it("returns the words it read, and deletes the clip", async () => {
		const calls = stubOpenAI();
		const res = await check(new Request("https://x/.netlify/functions/lipray-check?id=resp_1&file=file-1", { headers: lip }));
		expect(await res.json()).toEqual({
			status: "done",
			text: "hello ?",
			words: [{ word: "hello", alternatives: ["yellow"], confidence: 0.4 }, { word: "?", alternatives: [], confidence: 0 }],
			speaking: true,
			confidence: 0.35,
			observation: "lips partly hidden",
			viewpoint: "three-quarter",
			tokens: 5000,
		});
		expect(calls.some((c) => c.method === "DELETE")).toBe(true);
	});
});
