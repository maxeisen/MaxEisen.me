import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { pack, unpack, askRows } from "./pack.js";
import { send, receive, forget, isWaiting, linkFor, newKey } from "./handoff.js";
import { makeDemo } from "./demo.js";
import { openChat, readMessages, wordRows, queryRows, tapbackRows } from "./chatdb.js";
import { sqlite, makeDb, CHAT_SCHEMA, toAppleNs } from "./testDb.js";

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
const { default: server, sweep } = await import("../../../../../netlify/functions/threadcount-handoff.js");
const left = () => [...data.keys()].filter((k) => !k.startsWith("clips/"));

describe("pack", () => {
	it("brings everything back as it was", async () => {
		const demo = makeDemo(Date.UTC(2026, 5, 1));
		const all = { data: demo.data, direct: demo.rows, groups: demo.groups, cards: demo.cards };
		const back = await unpack(await pack(all));
		const plain = (r) => ({ ...r, ms: Math.round(r.ms), service: r.service ?? null });
		expect(back.direct).toEqual(all.direct.map(plain));
		expect(back.groups).toEqual(all.groups.map((g) => ({ ...g, rows: g.rows.map(plain) })));
		expect(back.cards).toEqual(all.cards);
		expect(back.data).toEqual({ ...all.data, date: all.data.date.map(Math.round) });
	});

	it("notices when some is missing", async () => {
		const demo = makeDemo(Date.UTC(2026, 5, 1));
		const packed = await pack({ data: demo.data, direct: demo.rows, groups: demo.groups, cards: [] });
		await expect(unpack(packed.subarray(0, packed.length / 2))).rejects.toThrow();
	});

	it.skipIf(!sqlite)("gives Ask the rows a database would", async () => {
		const { bytes } = makeDb((db) => {
			db.exec(CHAT_SCHEMA);
			db.exec("INSERT INTO handle (ROWID, id, service) VALUES (1, '+14165550101', 'iMessage'), (2, 'b@x.com', 'SMS'); INSERT INTO chat (ROWID, guid, display_name) VALUES (1, 'a', NULL), (2, 'b', 'Trip'); INSERT INTO chat_handle_join VALUES (1, 1), (2, 1), (2, 2)");
			const add = db.prepare("INSERT INTO message (ROWID, guid, text, handle_id, service, date, is_from_me, associated_message_type, associated_message_guid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
			[["hi", 1, "iMessage", 0, 0, null, 1], ["yo", 0, "SMS", 1, 0, null, 1], ["who's in?", 0, "iMessage", 1, 0, null, 2], ["me", 2, "SMS", 0, 0, null, 2], [null, 2, "SMS", 0, 2003, "p:0/m3", 2]].forEach(([text, h, service, mine, type, to, chat], i) => {
				add.run(i + 1, `m${i + 1}`, text, h, service, toAppleNs(Date.UTC(2026, 0, i + 1)), mine, type, to);
				db.prepare("INSERT INTO chat_message_join (chat_id, message_id) VALUES (?, ?)").run(chat, i + 1);
			});
		});
		const chat = openChat(bytes);
		const ask = askRows(await unpack(await pack({ data: readMessages(bytes), ...wordRows(chat), cards: [] })));
		const noChat = (rows) => [...rows].map((r) => r.filter((_, i) => i !== 7)); // chat ids are its own
		const packedRows = [...ask.rows];
		expect(noChat(packedRows)).toEqual(noChat(queryRows(openChat(bytes))));
		expect(packedRows.filter((r) => r[8]).every((r) => r[7] === 2)).toBe(true);
		expect(packedRows[0][7]).not.toBe(2);
		expect([...ask.tapbacks]).toEqual([...tapbackRows(chat)]);
		expect(ask.members).toContainEqual([2, "b@x.com"]);
	});
});

describe("the handoff", () => {
	const seen = [];
	beforeEach(() => {
		data.clear();
		seen.length = 0;
		vi.stubGlobal("fetch", (url, init) => {
			seen.push(url);
			return server(new Request(`https://x${url}`, init));
		});
	});
	afterEach(() => vi.unstubAllGlobals());
	const words = new TextEncoder().encode("the ugly mug lives ".repeat(400_000)); // 7.6 MB: three parts

	it("reaches the phone whole, unreadable and unnamed on the way, then is gone", async () => {
		const secret = await send(words);
		expect(await isWaiting(secret)).toBe(true);
		expect(left()).toHaveLength(4);
		for (const v of data.values()) expect(new TextDecoder("latin1").decode(typeof v === "string" ? new TextEncoder().encode(v) : v)).not.toMatch(/ugly mug/);
		expect(seen.join() + [...data.keys()].join()).not.toContain(secret);
		const got = await receive(secret);
		expect(got.length).toBe(words.length);
		expect(Buffer.compare(got, words)).toBe(0);
		await forget(secret);
		expect(left()).toEqual([]);
		expect(await isWaiting(secret)).toBe(false);
		await expect(receive(secret)).rejects.toThrow(/used or has expired/);
	});

	it("won't take parts swapped or changed, nor another's key", async () => {
		const secret = await send(words);
		const parts = left().filter((k) => k.includes("/part/")).sort();
		const [a, b] = parts.map((k) => data.get(k));
		data.set(parts[0], b).set(parts[1], a);
		await expect(receive(secret)).rejects.toThrow(/damaged/);
		await expect(receive(newKey())).rejects.toThrow(/used or has expired/);
	});

	it("is deleted after an hour, or when sending is stopped", async () => {
		await send(words);
		expect(await sweep(undefined, Date.now() + 1800e3)).toBe(0);
		expect(await sweep(undefined, Date.now() + 3601e3)).toBe(1);
		const stop = new AbortController();
		await expect(send(words, { signal: stop.signal, onProgress: () => stop.abort() })).rejects.toThrow();
		await vi.waitFor(() => expect(left()).toEqual([]));
	});

	it("keeps the key after the #, where servers don't see it", () => {
		const url = new URL(linkFor("k".repeat(43), "https://maxeisen.me"));
		expect(url.pathname + url.search).toBe("/experiments/threadcount");
		expect(url.hash).toBe(`#phone=${"k".repeat(43)}`);
	});
});
