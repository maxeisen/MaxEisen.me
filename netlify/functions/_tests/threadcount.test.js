import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

const { default: handler, config, DEFAULT_MODEL } = await import("../threadcount.js");

const URL_ = "https://x/.netlify/functions/threadcount";
const auth = { "x-threadcount-password": "ask" };

function stubOpenAI(reply = { sql: "SELECT COUNT(*) AS messages FROM messages", explanation: "How many messages you have." }) {
	const calls = [];
	vi.stubGlobal("fetch", vi.fn(async (input, init = {}) => {
		const url = String(input?.url ?? input);
		calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
		if (new URL(url).pathname.endsWith("/responses")) {
			return new Response(JSON.stringify({
				id: "resp_1", object: "response", status: "completed",
				output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: typeof reply === "string" ? reply : JSON.stringify(reply), annotations: [] }] }],
			}), { headers: { "content-type": "application/json" } });
		}
		return new Response("{}", { status: 404 });
	}));
	return calls;
}

const ask = (body, headers = auth) =>
	handler(new Request(URL_, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) }));

beforeEach(() => {
	stores.clear();
	process.env.THREADCOUNT_PASSWORD = "ask";
	process.env.OPENAI_API_KEY = "sk-test";
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const k of ["THREADCOUNT_PASSWORD", "THREADCOUNT_DAILY_QUESTIONS", "THREADCOUNT_MODEL", "OPENAI_API_KEY"]) delete process.env[k];
});

describe("threadcount function", () => {
	it("is rate-limited per IP", () => {
		expect(config.rateLimit).toMatchObject({ action: "rate_limit", windowLimit: 20 });
	});

	it("checks the password without calling the model", async () => {
		const calls = stubOpenAI();
		const ok = await handler(new Request(URL_, { headers: auth }));
		expect(await ok.json()).toEqual({ ok: true, role: "guest", questionsLeft: 200, paused: false });
		expect((await handler(new Request(URL_, { headers: { "x-threadcount-password": "nope" } }))).status).toBe(401);
		delete process.env.THREADCOUNT_PASSWORD;
		expect((await handler(new Request(URL_, { headers: auth }))).status).toBe(401);
		expect(calls).toHaveLength(0);
	});

	it("sends only the question, with the schema, and returns the SQL", async () => {
		const calls = stubOpenAI();
		const res = await ask({ question: "how many messages?", today: "2026-12-17", hasSelected: true, hasGroup: true });
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ sql: "SELECT COUNT(*) AS messages FROM messages", explanation: "How many messages you have.", questionsLeft: 199 });
		const req = calls[0].body;
		expect(req.model).toBe(DEFAULT_MODEL);
		expect(req.reasoning).toEqual({ effort: "low" });
		expect(req.store).toBe(false);
		expect(JSON.stringify(req.input)).toContain("A group chat is picked");
		expect(req.text.format).toMatchObject({ type: "json_schema", strict: true });
		expect(req.instructions).toContain("CREATE TABLE messages");
		expect(req.input).toContain("Question: how many messages?");
		expect(req.input).toContain("Today: 2026-12-17");
		expect(req.input).toContain("selected_person() works");
	});

	it("passes a failed query back for a fix", async () => {
		const calls = stubOpenAI();
		await ask({ question: "q", retry: { sql: "SELECT nope", error: "no such column: nope" } });
		expect(calls[0].body.input).toMatch(/failed\. Fix it\.\nSQL: SELECT nope\nError: no such column: nope/);
	});

	it("leaves out reasoning for a model that doesn't take it", async () => {
		process.env.THREADCOUNT_MODEL = "gpt-4.1-mini";
		const calls = stubOpenAI();
		await ask({ question: "q" });
		expect(calls[0].body.model).toBe("gpt-4.1-mini");
		expect(calls[0].body.reasoning).toBeUndefined();
	});

	it("refuses empty or overlong questions before spending anything", async () => {
		const calls = stubOpenAI();
		expect((await ask({ question: "  " })).status).toBe(400);
		expect((await ask({ question: "x".repeat(401) })).status).toBe(400);
		expect((await handler(new Request(URL_, { method: "POST", headers: auth, body: "not json" }))).status).toBe(400);
		expect(calls).toHaveLength(0);
		expect(stores.get("threadcount")?.data.size ?? 0).toBe(0);
	});

	it("stops at the daily budget and when paused", async () => {
		process.env.THREADCOUNT_DAILY_QUESTIONS = "1";
		stubOpenAI();
		expect((await ask({ question: "q" })).status).toBe(200);
		const over = await ask({ question: "q" });
		expect(over.status).toBe(429);
		expect(await over.json()).toMatchObject({ error: "daily_limit", limit: 1 });
		await stores.get("threadcount").set("paused", "1");
		expect((await ask({ question: "q" })).status).toBe(503);
	});

	it("reports a reply that isn't the JSON asked for", async () => {
		stubOpenAI("SELECT 1");
		const res = await ask({ question: "q" });
		expect(res.status).toBe(502);
		expect(await res.json()).toMatchObject({ error: "model_failed" });
	});
});
