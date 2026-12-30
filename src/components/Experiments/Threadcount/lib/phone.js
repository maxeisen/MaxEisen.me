// Messages as an iPhone's Shortcut sends them (see
// scripts/build-threadcount-shortcut.mjs), made into a small database laid
// out like chat.db, so everything after this works as it does for a Mac's.
//
// Apple's Shortcuts action doesn't say which messages are yours, only a name
// for who wrote each. A one-on-one chat is named after the other person, so
// whoever else writes in it is you. When that settles nothing, whoIsWho()
// says so and the page asks.

import { handleKey } from "./handles.js";

/** Between two messages in a batch. The Shortcut's builder has the same. */
export const BETWEEN = "\n␞␞␞\n";

const clean = (v) => (typeof v === "string" ? v.trim() : "");

/** @param {string[]} batches  newest first, as they were read */
export function parseRecords(batches) {
	const seen = new Set();
	const out = [];
	for (const piece of batches.flatMap((b) => b.split(BETWEEN))) {
		let r;
		try {
			r = JSON.parse(piece);
		} catch {
			continue;
		}
		// "+0500" isn't a time zone to every browser; "+05:00" is.
		const ms = Date.parse(clean(r.date).replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
		if (!Number.isFinite(ms)) continue;
		const m = { ms, body: typeof r.body === "string" ? r.body : "", from: clean(r.from), chat: clean(r.chat), chatId: clean(r.chatId), id: clean(r.id), type: clean(r.type).toLowerCase(), reaction: clean(r.reaction), to: clean(r.to), service: clean(r.service) || "iMessage" };
		// Stretches overlap by a second, and one can be read twice.
		const mark = m.id || JSON.stringify([ms, m.from, m.chat, m.chatId, m.body, m.reaction]);
		if (seen.has(mark) || m.type === "scheduled") continue;
		seen.add(mark);
		out.push(m);
	}
	return out.sort((a, b) => a.ms - b.ms);
}

const same = (a, b) => handleKey(a) === handleKey(b);

/** Messages by chat, each with the other person's address if it's one-on-one. */
function chatsOf(messages) {
	const chats = new Map();
	for (const m of messages) {
		const key = m.chatId || m.chat;
		if (!key) continue;
		if (!chats.has(key)) chats.set(key, { key, name: "", authors: new Set(), messages: [] });
		const c = chats.get(key);
		if (m.chat) c.name = m.chat; // the latest
		if (m.from) c.authors.add(m.from);
		c.messages.push(m);
	}
	for (const c of chats.values()) {
		c.group = c.key.includes(";+;") || (!c.key.includes(";-;") && c.authors.size > 2);
		c.address = c.group ? null : (c.key.split(";-;")[1] ?? null);
		c.isThem = (name) => same(name, c.name) || (!!c.address && same(name, c.address));
	}
	return [...chats.values()];
}

/**
 * Which names are the user's.
 * @returns {{ me: Set<string>, blankIsMe: boolean, unsure: string[] | null }}  unsure: names to ask about
 */
export function whoIsWho(messages) {
	const direct = chatsOf(messages).filter((c) => !c.group);
	const inChats = new Map(); // a name that isn't its chat's → how many chats
	for (const c of direct) for (const a of c.authors) if (!c.isThem(a)) inChats.set(a, (inChats.get(a) ?? 0) + 1);
	const ranked = [...inChats].sort((a, b) => b[1] - a[1]);
	const blanks = direct.some((c) => c.messages.some((m) => !m.from));

	const me = new Set();
	const usual = ranked[0]?.[1] > 1 && ranked[0][1] > (ranked[1]?.[1] ?? 0) ? ranked[0][0] : null;
	if (usual) me.add(usual);
	for (const c of direct) {
		// Two people in a chat: one is who it's named after, so the other's you.
		// If you're there under your usual name, a third name is them again.
		if (![...c.authors].some(c.isThem) || (usual && c.authors.has(usual))) continue;
		for (const a of c.authors) if (!c.isThem(a)) me.add(a);
	}
	if (me.size) return { me, blankIsMe: false, unsure: null };
	if (!ranked.length) return { me, blankIsMe: blanks, unsure: null };
	return { me, blankIsMe: false, unsure: ranked.slice(0, 8).map(([name]) => name) };
}

const TAPS = [
	["loved", "heart"],
	["liked", "like"],
	["disliked", "dislike"],
	["laughed at", "laugh"],
	["emphasized", "exclamation"],
	["questioned", "question mark"],
];
/** What Shortcuts may call each, beyond the past tense. */
const NAMES = ["love heart", "like thumbs up", "dislike thumbs down", "haha laugh", "emphasize emphasis exclamation", "question"].map((s) => s.split(" "));

/** A tapback's kind (tapbacks.js), or null: from its own field, else from its text, 'Loved “hello”'. */
export function readTap(m) {
	const removed = m.body.match(/^Removed an? (.+?) from [“"]?([\s\S]*?)[”"]?$/);
	const quoted = m.body.match(/^[^“"]*[“"]([\s\S]*)[”"]$/)?.[1] ?? null;
	const word = (removed?.[1] ?? m.reaction).toLowerCase();
	const text = m.body.toLowerCase();
	const base = removed ? 3000 : 2000;
	const target = removed?.[2] ?? quoted;
	let kind = TAPS.findIndex(([past, noun]) => text.startsWith(`${past} `) || (removed && word === noun));
	if (kind < 0 && /^200[0-5]$/.test(word)) kind = Number(word) % 1000;
	if (kind < 0 && word) kind = NAMES.findIndex((names) => names.some((n) => word.split(/\s+/).includes(n)));
	if (kind >= 0) return { type: base + kind, emoji: null, target };
	const emoji = `${m.reaction} ${m.body.match(/^Reacted (\S+) to /)?.[1] ?? ""} ${removed?.[1] ?? ""}`.match(/\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]*/u)?.[0];
	return emoji ? { type: base + 6, emoji, target } : null;
}

const isTap = (m) => m.type === "reaction" || !!m.reaction;

// The columns chatdb.js reads, and no others.
const SCHEMA = `
CREATE TABLE handle (id TEXT);
CREATE TABLE chat (display_name TEXT, group_id TEXT);
CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);
CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
CREATE TABLE message (guid TEXT, text TEXT, attributedBody BLOB, handle_id INTEGER, service TEXT, date INTEGER, is_from_me INTEGER, item_type INTEGER, associated_message_guid TEXT, associated_message_type INTEGER, associated_message_emoji TEXT, cache_has_attachments INTEGER);`;
const APPLE_EPOCH_S = Date.UTC(2001, 0, 1) / 1000;

/**
 * Fill an empty database.
 *
 * @param {(sql: string, values?: any[]) => void} run
 * @param {ReturnType<typeof parseRecords>} messages
 * @param {{ me: Set<string>, blankIsMe: boolean }} who
 * @returns {{ name: string, keys: string[] }[]}  names, as contact cards
 */
export function fillDatabase(run, messages, { me, blankIsMe }) {
	run(SCHEMA);
	const chats = chatsOf(messages);
	const isNumber = (s) => /^[+\d\s().-]{3,}$/.test(s) || s.includes("@");
	const cards = new Map();
	const addressOf = new Map(); // name → address, where a chat gave one
	for (const c of chats) if (c.address && c.name) addressOf.set(c.name.toLowerCase(), c.address);
	/** Someone known only by name still needs an address to be told apart by. */
	const address = (name) => {
		const id = addressOf.get(name.toLowerCase()) ?? (isNumber(name) ? name : `${name.toLowerCase().replace(/[\s@]+/g, ".")}@contacts`);
		if (!isNumber(name)) cards.set(handleKey(id), name);
		return id;
	};
	const handles = new Map(); // key → rowid
	const handle = (id) => {
		const key = handleKey(id);
		if (!handles.has(key)) {
			handles.set(key, handles.size + 1);
			run("INSERT INTO handle VALUES (?)", [id]);
		}
		return handles.get(key);
	};
	const isMine = (m) => (m.from ? me.has(m.from) : blankIsMe);

	let row = 0;
	chats.forEach((c, i) => {
		const chatId = i + 1;
		const others = [...c.authors].filter((a) => !me.has(a));
		const them = c.group ? null : handle(address(c.name || c.address || others[0] || c.key));
		const members = c.group ? new Set(others.map((a) => handle(address(a)))) : new Set([them]);
		// Messages names an unnamed group after its people; threadcount does that itself.
		const named = c.group && c.name && !others.some((a) => c.name.includes(a.split(" ")[0]));
		run("INSERT INTO chat VALUES (?, ?)", [named ? c.name : null, c.key]);
		// Two people need two members to be a group: only one other may have written.
		if (c.group && members.size < 2) members.add(handle(`someone.${chatId}@contacts`)).add(handle(`someone.else.${chatId}@contacts`));
		for (const h of members) run("INSERT INTO chat_handle_join VALUES (?, ?)", [chatId, h]);

		const latest = new Map(); // text → guid of the last message with it, for tapbacks that only quote
		for (const m of c.messages) {
			const guid = m.id || `m${row}`;
			const tap = isTap(m) ? readTap(m) : null;
			if (isTap(m) && !tap) continue;
			const target = tap ? m.to || latest.get(tap.target) || "unknown" : null;
			if (!tap && m.body) latest.set(m.body, guid);
			const mine = isMine(m);
			const from = mine ? 0 : c.group ? (m.from ? handle(address(m.from)) : 0) : them;
			run("INSERT INTO message VALUES (?, ?, NULL, ?, ?, ?, ?, 0, ?, ?, ?, ?)", [
				guid, m.body.replace(/\ufffc/g, "").trim() || null, from, m.service, Math.round(m.ms / 1000) - APPLE_EPOCH_S, mine ? 1 : 0, target, tap?.type ?? 0, tap?.emoji ?? null, tap || m.body.replace(/\ufffc/g, "").trim() ? 0 : 1,
			]);
			run("INSERT INTO chat_message_join VALUES (?, ?)", [chatId, ++row]);
		}
	});
	return [...cards].map(([key, name]) => ({ name, keys: [key] }));
}
