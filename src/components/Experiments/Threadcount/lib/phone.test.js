import { describe, it, expect, vi, beforeEach } from "vitest";
import { workflow, BETWEEN as SENT_BETWEEN } from "../../../../../scripts/build-threadcount-shortcut.mjs";
import { BETWEEN, parseRecords, whoIsWho, readTap, fillDatabase } from "./phone.js";
import { openChat, readMessages, wordRows } from "./chatdb.js";
import { sqlite, makeDb } from "./testDb.js";

const data = new Map();
vi.mock("@netlify/blobs", () => ({
	getStore: () => ({
		get: async (k, o) => (data.has(k) ? (o?.type === "json" ? JSON.parse(data.get(k)) : data.get(k)) : null),
		set: async (k, v) => void data.set(k, v),
		setJSON: async (k, v) => void data.set(k, JSON.stringify(v)),
		delete: async (k) => void data.delete(k),
		list: async ({ prefix = "" } = {}) => ({ blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
	}),
}));
const { default: relay } = await import("../../../../../netlify/functions/threadcount-relay.js");
const { default: cleanup } = await import("../../../../../netlify/functions/threadcount-relay-cleanup.js");
const SITE = "https://maxeisen.me";
const call = async (query, { token, method = "GET", body } = {}) => {
	const res = await relay(new Request(`${SITE}/.netlify/functions/threadcount-relay${query}`, { method, headers: token ? { "x-threadcount-relay": token } : {}, body: body && JSON.stringify(body) }));
	return { status: res.status, ...(await res.json()) };
};

/**
 * Runs the Shortcut's own actions, one by one, against a made-up phone.
 * Throws on any action or parameter it doesn't know, so what's tested is what ships.
 */
async function runShortcut(token, phone, { dieAfter = Infinity } = {}) {
	const { WFWorkflowActions: actions } = workflow(SITE);
	const vars = {};
	const outputs = {};
	const asText = (v) => (v == null ? "" : Array.isArray(v) ? v.map(asText).join("\n") : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v));
	const value = (ref) => {
		if (ref.Type === "ExtensionInput") return token;
		if (ref.Type === "ActionOutput" && !(ref.OutputUUID in outputs)) throw new Error(`nothing made ${ref.OutputName}`);
		if (ref.Type === "Variable" && !(ref.VariableName in vars)) throw new Error(`no variable ${ref.VariableName}`);
		const start = ref.Type === "Variable" ? vars[ref.VariableName] : outputs[ref.OutputUUID];
		return (ref.Aggrandizements ?? []).reduce((v, a) => v?.[a.PropertyName], start);
	};
	const text = (t) => (typeof t === "string" ? t : [...t.Value.string].map((ch, i) => (ch === "\ufffc" ? asText(value(t.Value.attachmentsByRange[`{${i}, 1}`])) : ch)).join(""));
	const dict = (f) => Object.fromEntries(f.Value.WFDictionaryFieldValueItems.map((i) => [text(i.WFKey), text(i.WFValue)]));
	const endOf = (i) => actions.findIndex((a, j) => j > i && a.WFWorkflowActionParameters.GroupingIdentifier === actions[i].WFWorkflowActionParameters.GroupingIdentifier);
	const alerts = [];
	let depth = 0;
	let finds = 0;
	class Exit extends Error {}

	async function run(from, to) {
		let last;
		for (let i = from; i < to; i++) {
			const { WFWorkflowActionIdentifier: id, WFWorkflowActionParameters: p } = actions[i];
			let out;
			switch (id.split(".").slice(-1)[0]) {
				case "gettext": out = text(p.WFTextActionText); break;
				case "setvariable": vars[p.WFVariableName] = value(p.WFInput.Value); break;
				case "alert": alerts.push(p.WFAlertActionTitle); break;
				case "exit": throw new Exit();
				case "count": out = value(p.Input.Value).length; break;
				case "getvalueforkey": out = value(p.WFInput.Value)[p.WFDictionaryKey]; break;
				case "date": out = new Date(asText(value(p.WFInput.Value))); expect(+out).not.toBeNaN(); break;
				case "dictionary": out = dict(p.WFItems); break;
				case "combine": out = value(p.text.Value).map(asText).join(p.WFTextCustomSeparator); break;
				case "downloadurl": {
					const res = await relay(new Request(p.WFURL, { method: p.WFHTTPMethod, headers: dict(p.WFHTTPHeaders), body: JSON.stringify(dict(p.WFJSONValues)) }));
					out = await res.json();
					break;
				}
				case "MessageEntity": {
					if (++finds > dieAfter) throw new Error("The operation took too long");
					const [after, before] = p.WFContentItemFilter.Value.WFActionParameterFilterTemplates.map((t) => value(t.Values.Date.Value));
					out = phone.filter((m) => m.date > after && m.date < before).slice(0, p.WFContentItemLimitNumber);
					break;
				}
				case "conditional": {
					const end = endOf(i);
					const v = value(p.WFInput.Variable.Value);
					const yes = p.WFCondition === 4 ? asText(v) === text(p.WFConditionalActionString) : p.WFCondition === 2 ? v > Number(p.WFNumberValue) : v < Number(p.WFNumberValue);
					if (yes) await run(i + 1, end);
					i = end;
					break;
				}
				case "each": {
					const end = endOf(i);
					depth++;
					const results = [];
					for (const item of value(p.WFInput.Value)) {
						vars[depth > 1 ? `Repeat Item ${depth}` : "Repeat Item"] = item;
						results.push(await run(i + 1, end));
					}
					depth--;
					outputs[actions[end].WFWorkflowActionParameters.UUID] = results;
					i = end;
					break;
				}
				default: throw new Error(`unknown action ${id}`);
			}
			if (out !== undefined) outputs[p.UUID] = last = out;
		}
		return last;
	}
	// The outer Repeat shares its last word with Count, so it's run by hand.
	const loop = actions.findIndex((a) => a.WFWorkflowActionIdentifier.endsWith("repeat.count"));
	// And "date" is also how Format Date ends.
	for (const a of actions) if (a.WFWorkflowActionIdentifier.endsWith("format.date")) a.WFWorkflowActionIdentifier = "gettext", (a.WFWorkflowActionParameters.WFTextActionText = a.WFWorkflowActionParameters.WFDate);
	try {
		await run(0, loop);
		depth = 1;
		const end = endOf(loop);
		for (let n = 0; n < actions[loop].WFWorkflowActionParameters.WFRepeatCount; n++) await run(loop + 1, end);
		depth = 0;
		await run(end + 1, actions.length);
	} catch (err) {
		if (!(err instanceof Exit)) alerts.push(err.message);
	}
	return alerts;
}

/** The page's side: everything that arrived. */
async function collect(token) {
	const { batches, ...rest } = await call("", { token });
	return { ...rest, batches: await Promise.all(Array.from({ length: batches }, async (_, i) => (await call(`?batch=${i}`, { token })).records)) };
}

const NOW = Date.now();
const DAY = 864e5;
let n = 0;
const says = (ago, author, body, chat = "Maya Okafor", more = {}) => ({ date: new Date(Math.floor((NOW - ago) / 1000) * 1000), author, body, conversation: { displayName: chat, conversationGUID: more.chatId }, GUID: `G${++n}`, messageType: "Unspecified", service: "iMessage", ...more });

beforeEach(() => data.clear());

describe("an import, from the Shortcut to the page", () => {
	it("brings every message once, through a day too full to read at once, and leaves nothing behind", async () => {
		const phone = [
			...Array.from({ length: 1200 }, (_, i) => says(2 * DAY + i * 20_000, i % 2 ? "Max" : "Maya Okafor", `busy ${i}`)),
			...Array.from({ length: 60 }, (_, i) => says(4 * DAY + i * 4 * DAY, i % 3 ? "Max" : "Maya Okafor", `slow ${i}`)),
			says(400 * DAY, "Max", "too old"),
		];
		const { token } = await call("?do=start", { method: "POST", body: { days: 365 } });
		expect(await runShortcut(token, phone)).toEqual(["Send messages to threadcount?", "All done"]);
		expect([...data].join()).not.toMatch(/busy|Maya/); // sealed
		expect([...data].join()).not.toContain(token);
		const got = await collect(token);
		expect(got).toMatchObject({ done: true, skipped: 0 });
		expect(parseRecords(got.batches).map((m) => m.body).sort()).toEqual(phone.slice(0, -1).map((m) => m.body).sort());
		await call("", { token, method: "DELETE" });
		expect([...data.keys()].filter((k) => !k.startsWith("clips/"))).toEqual([]);
		expect((await call("", { token })).status).toBe(404);
	});

	it("picks up where a run died, asking for less", async () => {
		const phone = Array.from({ length: 300 }, (_, i) => says(i * DAY / 10, "Max", `m${i}`));
		const { token } = await call("?do=start", { method: "POST", body: { days: 30 } });
		await runShortcut(token, phone, { dieAfter: 3 });
		expect((await call("", { token })).done).toBe(false);
		await runShortcut(token, phone);
		expect(parseRecords((await collect(token)).batches)).toHaveLength(300);
	});

	it("ends in sensible time for a whole empty history", async () => {
		const { token } = await call("?do=start", { method: "POST", body: { days: 0 } });
		expect(await runShortcut(token, [])).toContain("All done");
		expect(await collect(token)).toMatchObject({ done: true, found: 0 });
	});

	it("turns away strangers and repeats, and cleans up what's abandoned", async () => {
		expect((await call("", { token: "x".repeat(43) })).status).toBe(404);
		const { token } = await call("?do=start", { method: "POST", body: { days: 30 } });
		const first = await call("?do=next", { token, method: "POST", body: {} });
		const reply = { from: first.from, to: first.to, count: "1", records: "one" };
		await call("?do=batch", { token, method: "POST", body: reply });
		await call("?do=batch", { token, method: "POST", body: reply });
		expect((await collect(token)).batches).toEqual(["one"]);
		vi.spyOn(console, "log").mockImplementation(() => {});
		await cleanup();
		expect((await call("", { token })).status).toBe(200);
		vi.spyOn(Date, "now").mockReturnValue(NOW + 2 * 3600e3);
		await cleanup();
		expect([...data.keys()].filter((k) => !k.startsWith("clips/"))).toEqual([]);
		vi.restoreAllMocks();
	});

	it("never compares a value straight from a dictionary, which stops a real iPhone", () => {
		const actions = workflow(SITE).WFWorkflowActions.map((a) => a.WFWorkflowActionParameters);
		const compared = actions.filter((p) => p.WFConditionalActionString).map((p) => p.WFInput.Variable.Value.VariableName);
		expect(compared).toEqual(["More"]);
		for (const name of compared) for (const p of actions) if (p.WFVariableName === name) expect(p.WFInput.Value.OutputName).toBe("Text");
	});

	it("agrees with the page on what's between messages", () => expect(SENT_BETWEEN).toBe(BETWEEN));
});

const msg = (from, chat, more = {}) => ({ ms: NOW, body: "hi", from, chat, chatId: "", id: `W${++n}`, type: "", reaction: "", to: "", service: "iMessage", ...more });

describe("whoIsWho", () => {
	it("knows you as whoever a chat isn't named after", () => {
		expect(whoIsWho([msg("Maya", "Maya"), msg("Max", "Maya"), msg("Max", "Sam")])).toEqual({ me: new Set(["Max"]), blankIsMe: false, unsure: null });
	});
	it("doesn't take someone writing from another address for you", () => {
		const { me } = whoIsWho([msg("Maya", "Maya"), msg("Max", "Maya"), msg("maya@x.com", "Maya"), msg("Sam", "Sam"), msg("Max", "Sam")]);
		expect(me).toEqual(new Set(["Max"]));
	});
	it("asks when names don't settle it, and takes no name at all to be you", () => {
		expect(whoIsWho([msg("M. Okafor", "Maya"), msg("Max", "Maya")]).unsure).toEqual(["M. Okafor", "Max"]);
		expect(whoIsWho([msg("Maya", "Maya"), msg("", "Maya")])).toMatchObject({ blankIsMe: true, unsure: null });
	});
});

describe("readTap", () => {
	it("reads the field, or the words", () => {
		expect(readTap(msg("", "", { reaction: "Love", body: "" }))).toMatchObject({ type: 2000 });
		expect(readTap(msg("", "", { body: "Laughed at “so good”" }))).toEqual({ type: 2003, emoji: null, target: "so good" });
		expect(readTap(msg("", "", { body: "Disliked “x”" }))).toMatchObject({ type: 2002 });
		expect(readTap(msg("", "", { body: "Reacted 🔥 to “x”" }))).toEqual({ type: 2006, emoji: "🔥", target: "x" });
		expect(readTap(msg("", "", { body: "Removed a heart from “x”" }))).toEqual({ type: 3000, emoji: null, target: "x" });
	});
});

describe.skipIf(!sqlite)("the database it makes", () => {
	it("reads like a Mac's: sides, names, groups and tapbacks", () => {
		const group = { chatId: "iMessage;+;chat123" };
		const messages = [
			msg("Maya", "Maya", { ms: NOW - 9000, chatId: "iMessage;-;+14165550142", body: "hello" }),
			msg("Max", "Maya", { ms: NOW - 8000, chatId: "iMessage;-;+14165550142", body: "hey" }),
			msg("Maya", "Maya", { ms: NOW - 7000, chatId: "iMessage;-;+14165550142", type: "reaction", body: "Loved “hey”" }),
			msg("Max", "Sam", { ms: NOW - 6500, body: "\ufffc" }),
			msg("Max", "Trip", { ms: NOW - 6000, body: "where?", ...group, id: "Q" }),
			msg("Maya", "Trip", { ms: NOW - 5000, body: "there", ...group }),
			msg("Jordan", "Trip", { ms: NOW - 4000, type: "reaction", reaction: "Question", to: "Q", body: "", ...group }),
		];
		let cards;
		const { bytes } = makeDb((db) => {
			cards = fillDatabase((sql, v) => (v ? db.prepare(sql).run(...v) : db.exec(sql)), messages, whoIsWho(messages));
		});
		const read = readMessages(bytes);
		expect([...read.fromMe]).toEqual([0, 1, 1, 1, 0]);
		expect(read).toMatchObject({ reactions: 2, inGroups: 2 });
		expect(cards).toContainEqual({ name: "Maya", keys: ["4165550142"] });
		expect(cards.map((c) => c.name)).toContain("Sam");
		const { direct, groups } = wordRows(openChat(bytes));
		expect(direct.map((r) => [r.text, r.media, r.taps?.[0]?.kind])).toEqual([["hello", false, undefined], ["hey", false, 0], [null, true, undefined]]);
		expect(groups).toHaveLength(1);
		expect(groups[0]).toMatchObject({ name: "Trip", members: ["4165550142", "jordan@contacts"] });
		expect(groups[0].rows.map((r) => [r.key, r.taps?.[0]])).toEqual([[null, { mine: false, key: "jordan@contacts", kind: 5, emoji: null }], ["4165550142", undefined]]);
	});
});
