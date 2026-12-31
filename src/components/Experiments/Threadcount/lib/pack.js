// Everything threadcount read, small enough to send to a phone: messages,
// tapbacks, groups and names, without photos or the rest of chat.db. It's
// gzipped lines of JSON, a header and then a message on each, so neither end
// has to hold it all as one string.
//
// A phone's workers take { packed: bytes } where they'd take a database.

import { localTimestamp } from "./chatdb.js";
import { tapWord } from "./tapbacks.js";

const VERSION = 1;

/**
 * @param {{ data: ReturnType<typeof import("./chatdb.js").readMessages>, direct: object[], groups: object[], cards: object[] }} all
 * @returns {Promise<Uint8Array>}
 */
export async function pack({ data, direct, groups, cards }) {
	const keys = new Map(data.handles.map((h, i) => [h.key, i]));
	const at = (key) => (key === null || key === undefined ? -1 : (keys.get(key) ?? -1));
	const line = (r) => [r.id, Math.round(r.ms), r.mine ? 1 : 0, at(r.key), r.text, r.media ? 1 : 0, r.service ?? null, ...(r.taps || r.files ? [(r.taps ?? []).map((t) => [t.mine ? 1 : 0, at(t.key), t.kind, t.emoji])] : []), ...(r.files ? [r.files.map(sent)] : [])];
	// What each file was. A document's label is its name; a photo's name says nothing.
	const sent = ({ kind, name }) => (kind === "file" || kind === "audio" ? [kind, name] : [kind]);
	function* lines() {
		const { handles, reactions, inGroups } = data;
		yield { v: VERSION, handles, reactions, inGroups, cards, count: data.date.length, direct: direct.length, groups: groups.map(({ rows, ...g }) => ({ ...g, count: rows.length })) };
		// The counts, which take in a few messages no conversation claims.
		const step = 5000;
		for (let i = 0; i < data.date.length; i += step) {
			let last = 0;
			const dates = Array.from(data.date.subarray(i, i + step), (ms) => {
				const gap = Math.round(ms) - last;
				last += gap;
				return gap;
			});
			yield [dates, [...data.fromMe.subarray(i, i + step)].join(""), [...data.handle.subarray(i, i + step)]];
		}
		for (const r of direct) yield line(r);
		for (const g of groups) for (const r of g.rows) yield line(r);
	}
	const encoder = new TextEncoder();
	const source = lines();
	const text = new ReadableStream({
		pull(controller) {
			let chunk = "";
			while (chunk.length < 65536) {
				const { value, done } = source.next();
				if (done) {
					if (chunk) controller.enqueue(encoder.encode(chunk));
					return controller.close();
				}
				chunk += `${JSON.stringify(value)}\n`;
			}
			controller.enqueue(encoder.encode(chunk));
		},
	});
	return new Uint8Array(await new Response(text.pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
}

/** What pack() was given. */
export async function unpack(bytes) {
	const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
	const decoder = new TextDecoder();
	let rest = "";
	let head = null;
	let data = null;
	let filled = 0;
	let next = null; // where the next message goes
	const direct = [];

	function take(value) {
		if (!head) {
			if (value.v !== VERSION) throw new Error("it was made by another version of this page");
			head = value;
			const { handles, reactions, inGroups, count } = head;
			data = { date: new Float64Array(count), fromMe: new Uint8Array(count), handle: new Int32Array(count), handles, reactions, inGroups };
			head.groups = head.groups.map((g) => ({ ...g, rows: [] }));
			const lists = [{ rows: direct, count: head.direct }, ...head.groups];
			next = () => {
				while (lists[0].rows.length >= lists[0].count) lists.shift();
				return lists[0].rows;
			};
			return;
		}
		if (filled < head.count) {
			const [dates, mine, handle] = value;
			let ms = 0;
			dates.forEach((gap, i) => (data.date[filled + i] = ms += gap));
			for (let i = 0; i < mine.length; i++) data.fromMe[filled + i] = mine.charCodeAt(i) - 48;
			data.handle.set(handle, filled);
			filled += dates.length;
			return;
		}
		const [id, ms, mine, key, text, media, service, taps, files] = value;
		const keyOf = (i) => (i < 0 ? null : head.handles[i].key);
		const row = { id, ms, mine: !!mine, key: keyOf(key), text, media: !!media, service };
		if (taps?.length) row.taps = taps.map(([m, k, kind, emoji]) => ({ mine: !!m, key: keyOf(k), kind, emoji }));
		if (files) row.files = files.map(([kind, name = null]) => ({ kind, name }));
		next().push(row);
	}

	for (;;) {
		const { value, done } = await reader.read();
		const pieces = (rest + (done ? decoder.decode() : decoder.decode(value, { stream: true }))).split("\n");
		rest = pieces.pop();
		for (const p of pieces) take(JSON.parse(p));
		if (done) break;
	}
	const kept = direct.length + (head?.groups.reduce((n, g) => n + g.rows.length, 0) ?? 0);
	if (!head || filled < head.count || kept < head.direct + head.groups.reduce((n, g) => n + g.count, 0)) throw new Error("part of it is missing");
	return { data, direct, groups: head.groups.map(({ count, ...g }) => g), cards: head.cards };
}

/** The same rows chatdb.js's queryRows(), chatMemberRows() and tapbackRows() make, for Ask. */
export function askRows({ data, direct, groups }) {
	const idOf = new Map(data.handles.map((h) => [h.key, h.ids[0]]));
	const address = (key) => (key === null ? null : (idOf.get(key) ?? key));
	const chatOf = new Map(); // handle key → a chat id no group has
	let nextChat = 1 + Math.max(0, ...groups.flatMap((g) => g.chats));
	for (const r of direct) if (!chatOf.has(r.key)) chatOf.set(r.key, nextChat++);
	const row = (r, chat, group) => [r.id, localTimestamp(r.ms), r.mine ? 1 : 0, r.text, r.media ? 1 : 0, address(r.key), null, chat, group ? 1 : 0, group?.name ?? null, r.service ?? null];
	function* rows() {
		for (const r of direct) yield row(r, chatOf.get(r.key), null);
		for (const g of groups) for (const r of g.rows) yield row(r, g.id, g);
	}
	function* tapbacks() {
		for (const list of [direct, ...groups.map((g) => g.rows)]) for (const r of list) for (const t of r.taps ?? []) yield [r.id, t.mine ? 1 : 0, address(t.key), null, tapWord(t)];
	}
	return {
		rows: rows(),
		members: [...[...chatOf].map(([key, chat]) => [chat, address(key)]), ...groups.flatMap((g) => g.members.map((k) => [g.id, address(k)]))],
		tapbacks: tapbacks(),
	};
}
