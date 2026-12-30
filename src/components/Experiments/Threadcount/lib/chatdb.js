// Messages' database (chat.db on a Mac, sms.db in an iPhone backup) read into
// the few arrays threadcount works from: one entry per message, oldest first.
//
// What counts as a message: anything someone sent, minus tapbacks and other
// reactions (associated_message_type ≠ 0) and the group events Messages logs
// as rows (item_type ≠ 0: renames, people joining or leaving).
//
// Who a message is with: its chat. A chat with one other handle is a 1:1
// conversation and the message belongs to that handle; a message in a group
// chat counts in the totals but has no one handle (-1).

import { openDatabase, SqliteError } from "./sqlite.js";
import { handleKey } from "./handles.js";
import { messageText } from "./messageText.js";
import { standing, tapWord } from "./tapbacks.js";
import { attachmentOf } from "./attachments.js";

// Messages' dates count from 2001-01-01 UTC: in seconds in older databases,
// nanoseconds since macOS 10.13 / iOS 11.
const APPLE_EPOCH_MS = Date.UTC(2001, 0, 1);

/** A Messages date column as Unix milliseconds, or null for none. */
export function appleDateToMs(d) {
	if (typeof d !== "number" || !d) return null;
	return APPLE_EPOCH_MS + (Math.abs(d) > 1e14 ? d / 1e6 : d * 1000);
}

export class NotMessagesError extends Error {}

/**
 * Open a Messages database and read who's in which chat: everything both
 * readMessages() and queryRows() need before they go through the messages.
 *
 * @param {Uint8Array} bytes  chat.db (or sms.db)
 * @param {{ wal?: Uint8Array }} [opts]
 */
export function openChat(bytes, { wal = null } = {}) {
	let db;
	try {
		db = openDatabase(bytes, { wal });
	} catch (err) {
		if (err instanceof SqliteError) throw new NotMessagesError("This file isn't a database. Drop chat.db itself (an encrypted iPhone backup won't open either).");
		throw err;
	}
	const tables = new Set(db.tables().map((t) => t.toLowerCase()));
	for (const t of ["message", "handle", "chat", "chat_handle_join", "chat_message_join"]) {
		if (!tables.has(t)) throw new NotMessagesError("This is a database, but not Messages' one. Look for chat.db in ~/Library/Messages.");
	}

	// Handles, merged by key: an iMessage and an SMS handle for one number
	// are one person here.
	const handles = [];
	const byKey = new Map();
	const handleIndex = new Map(); // handle ROWID → index into handles
	const handleId = new Map(); // handle ROWID → the id as stored ("+16045550123")
	for (const [rowid, id] of db.rows("handle", ["rowid", "id"])) {
		const key = handleKey(id);
		if (!key) continue;
		let i = byKey.get(key);
		if (i === undefined) {
			i = handles.length;
			byKey.set(key, i);
			handles.push({ key, ids: [] });
		}
		if (!handles[i].ids.includes(id)) handles[i].ids.push(id);
		handleIndex.set(rowid, i);
		handleId.set(rowid, id);
	}

	// Each chat's other people (handle ROWIDs); a chat with exactly one is 1:1.
	const chatMembers = new Map();
	for (const [chatId, hid] of db.rows("chat_handle_join", ["chat_id", "handle_id"])) {
		if (!handleIndex.has(hid)) continue;
		let set = chatMembers.get(chatId);
		if (!set) chatMembers.set(chatId, (set = new Set()));
		set.add(hid);
	}
	const chatOf = new Map(); // message ROWID → chat ROWID
	for (const [chatId, messageId] of db.rows("chat_message_join", ["chat_id", "message_id"])) {
		if (!chatOf.has(messageId)) chatOf.set(messageId, chatId);
	}
	return { db, handles, handleIndex, handleId, chatMembers, chatOf };
}

/**
 * @param {Uint8Array} bytes  chat.db (or sms.db)
 * @param {{ wal?: Uint8Array, onStage?: (stage: string) => void }} [opts]
 * @returns {{
 *   date: Float64Array, fromMe: Uint8Array, handle: Int32Array,
 *   handles: { key: string, ids: string[] }[],
 *   reactions: number, inGroups: number,
 * }}
 */
export function readMessages(bytes, { wal = null, onStage = () => {} } = {}) {
	onStage("Reading contacts and chats");
	const { db, handles, handleIndex, chatMembers, chatOf } = openChat(bytes, { wal });

	onStage("Reading messages");
	const dates = [];
	const fromMe = [];
	const who = [];
	let reactions = 0;
	let inGroups = 0;
	const cols = ["rowid", "date", "is_from_me", "handle_id", "associated_message_type", "item_type"];
	for (const [rowid, date, mine, handleId, assoc, itemType] of db.rows("message", cols)) {
		if (assoc) {
			reactions++;
			continue;
		}
		if (itemType) continue;
		const ms = appleDateToMs(date);
		if (ms === null) continue;

		let h = -1;
		const chatId = chatOf.get(rowid);
		const people = chatId === undefined ? null : chatMembers.get(chatId);
		if (people && people.size === 1) h = handleIndex.get(people.values().next().value);
		else if (people && people.size > 1) inGroups++;
		else if (!people && handleId) h = handleIndex.get(handleId) ?? -1; // no chat row: fall back to the message's own handle

		dates.push(ms);
		fromMe.push(mine ? 1 : 0);
		who.push(h);
	}

	onStage("Sorting");
	const order = Array.from(dates.keys()).sort((a, b) => dates[a] - dates[b]);
	const n = order.length;
	const out = {
		date: new Float64Array(n),
		fromMe: new Uint8Array(n),
		handle: new Int32Array(n),
		handles,
		reactions,
		inGroups,
	};
	for (let k = 0; k < n; k++) {
		const i = order[k];
		out.date[k] = dates[i];
		out.fromMe[k] = fromMe[i];
		out.handle[k] = who[i];
	}
	return out;
}

/** Unix ms → local 'YYYY-MM-DD HH:MM:SS'. */
export function localTimestamp(ms) {
	const d = new Date(ms);
	const p = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * The rows of the "Ask" database's messages table (see SCHEMA in
 * netlify/functions/_shared/threadcount.js), in that column order, for the
 * same messages readMessages() counts.
 *
 * @param {ReturnType<typeof openChat>} chat
 * @yields {[id, sent_at, is_from_me, text, has_attachment, handle, contact_name, chat_id, is_group, group_name, service]}
 */
export function* queryRows({ db, handleId, chatMembers, chatOf }) {
	const groupName = new Map();
	for (const [rowid, name] of db.rows("chat", ["rowid", "display_name"])) if (name) groupName.set(rowid, name);

	const cols = ["rowid", "date", "is_from_me", "handle_id", "associated_message_type", "item_type", "text", "attributedBody", "cache_has_attachments", "service"];
	for (const [rowid, date, mine, hid, assoc, itemType, text, body, attachments, service] of db.rows("message", cols)) {
		if (assoc || itemType) continue;
		const ms = appleDateToMs(date);
		if (ms === null) continue;
		const chatId = chatOf.get(rowid) ?? 0;
		const members = chatMembers.get(chatId);
		const isGroup = members ? members.size > 1 : false;
		let handle = null;
		if (members && members.size === 1) handle = handleId.get(members.values().next().value) ?? null;
		else if (!mine && hid) handle = handleId.get(hid) ?? null;
		yield [rowid, localTimestamp(ms), mine ? 1 : 0, messageText(text, body), attachments ? 1 : 0, handle, null, chatId, isGroup ? 1 : 0, isGroup ? (groupName.get(chatId) ?? null) : null, service ?? null];
	}
}

/** [chat_id, handle] for everyone in each chat but the user. */
export function chatMemberRows({ handleId, chatMembers }) {
	const out = [];
	for (const [chatId, set] of chatMembers) for (const hid of set) out.push([chatId, handleId.get(hid)]);
	return out;
}

/**
 * The tapbacks on each message, as they stand now.
 *
 * @param {ReturnType<typeof openChat>} chat
 * @returns {Map<number, { mine: boolean, hid: number | null, kind: number, emoji: string | null }[]>}  by message ROWID
 */
export function readTapbacks({ db, handleIndex }) {
	const sent = [];
	const rowOf = new Map(); // guid → ROWID
	const cols = ["rowid", "guid", "date", "is_from_me", "handle_id", "associated_message_type", "associated_message_guid", "associated_message_emoji"];
	for (const [rowid, guid, date, mine, hid, type, target, emoji] of db.rows("message", cols)) {
		if (!type) rowOf.set(guid, rowid);
		else if (type >= 2000 && type < 4000 && target) {
			const who = mine ? "me" : String(handleIndex.get(hid) ?? "?");
			sent.push({ ms: appleDateToMs(date) ?? 0, type, target: String(target), who, mine: !!mine, hid: mine ? null : hid, emoji: type % 1000 === 6 ? (emoji ?? null) : null });
		}
	}
	const out = new Map();
	for (const { guid, mine, hid, kind, emoji } of standing(sent)) {
		const rowid = rowOf.get(guid);
		if (rowid === undefined) continue; // on a message this file doesn't have
		if (!out.has(rowid)) out.set(rowid, []);
		out.get(rowid).push({ mine, hid, kind, emoji });
	}
	return out;
}

/**
 * Group chats, each with every chat row Messages keeps for it: one group can
 * have several (iMessage and SMS, or a new one after a change of phone). Two
 * rows are one group if they share a group_id, or have both the same people
 * and the same name (or both no name).
 *
 * @param {ReturnType<typeof openChat>} chat
 * @returns {{ id: number, name: string | null, chats: number[], members: string[] }[]}  members: handle keys
 */
export function readGroups({ db, handles, handleIndex, chatMembers }) {
	const groups = new Set();
	const by = new Map(); // "id:…" or "people:…" → group
	for (const [rowid, name, groupId] of db.rows("chat", ["rowid", "display_name", "group_id"])) {
		const hids = chatMembers.get(rowid);
		if (!hids || hids.size < 2) continue;
		const members = new Set([...hids].map((h) => handles[handleIndex.get(h)].key));
		const signs = [`people:${[...members].sort().join(",")}|${name || ""}`];
		if (groupId) signs.push(`id:${groupId}`);
		const group = { id: rowid, name: name || null, chats: [rowid], members };
		for (const old of new Set(signs.map((s) => by.get(s)).filter(Boolean))) {
			group.id = Math.min(group.id, old.id);
			group.name ??= old.name; // the newest row's name, if it has one
			group.chats.push(...old.chats);
			for (const m of old.members) group.members.add(m);
			signs.push(...old.signs);
			groups.delete(old);
		}
		group.signs = signs;
		for (const s of signs) by.set(s, group);
		groups.add(group);
	}
	return [...groups].map(({ id, name, chats, members }) => ({ id, name, chats, members: [...members] }));
}

/**
 * What was sent in each message besides words, by message ROWID; null for one
 * that has only a link preview's parts.
 *
 * @param {ReturnType<typeof openChat>} chat
 * @returns {Map<number, import("./attachments.js").Attachment[] | null>}
 */
export function readAttachments({ db }) {
	const out = new Map();
	const tables = new Set(db.tables().map((t) => t.toLowerCase()));
	if (!tables.has("attachment") || !tables.has("message_attachment_join")) return out;
	const files = new Map();
	for (const [rowid, path, type, name, sticker, hidden] of db.rows("attachment", ["rowid", "filename", "mime_type", "transfer_name", "is_sticker", "hide_attachment"])) {
		files.set(rowid, attachmentOf({ path, type, name, sticker, hidden }));
	}
	for (const [messageId, attachmentId] of db.rows("message_attachment_join", ["message_id", "attachment_id"])) {
		if (!files.has(attachmentId)) continue;
		const file = files.get(attachmentId);
		if (!out.get(messageId)) out.set(messageId, file && [file]);
		else if (file) out.get(messageId).push(file);
	}
	return out;
}

/**
 * @typedef {{ id: number, ms: number, mine: boolean, key: string | null, text: string | null, media: boolean, service: string | null,
 *   files?: import("./attachments.js").Attachment[],
 *   taps?: { mine: boolean, key: string | null, kind: number, emoji: string | null }[] }} WordRow
 *   key: one-on-one, the other person; in a group, who sent it (null for you, or if it isn't known)
 */

/**
 * Every message with its words and tapbacks, oldest first: one-on-one ones
 * (the same ones readMessages() gives a handle to), and each group's.
 *
 * @param {ReturnType<typeof openChat>} chat
 * @returns {{ direct: WordRow[], groups: { id: number, name: string | null, chats: number[], members: string[], rows: WordRow[] }[] }}
 */
export function wordRows(chat) {
	const { db, handles, handleIndex, chatMembers, chatOf } = chat;
	const keyOf = (hid) => handles[handleIndex.get(hid)]?.key ?? null;
	const taps = readTapbacks(chat);
	const files = readAttachments(chat);
	const groups = readGroups(chat).map((g) => ({ ...g, rows: [] }));
	const groupOf = new Map(groups.flatMap((g) => g.chats.map((c) => [c, g])));

	const direct = [];
	const cols = ["rowid", "date", "is_from_me", "handle_id", "associated_message_type", "item_type", "text", "attributedBody", "cache_has_attachments", "service"];
	for (const [rowid, date, mine, hid, assoc, itemType, text, body, attachments, service] of db.rows("message", cols)) {
		if (assoc || itemType) continue;
		const ms = appleDateToMs(date);
		if (ms === null) continue;
		const chatId = chatOf.get(rowid);
		const members = chatMembers.get(chatId);
		const group = groupOf.get(chatId);
		const key = group ? (mine ? null : keyOf(hid)) : keyOf(members ? members.values().next().value : hid);
		if (!group && key === null) continue;
		const row = { id: rowid, ms, mine: !!mine, key, text: messageText(text, body), media: !!attachments, service: service ?? null };
		if (files.get(rowid)) row.files = files.get(rowid);
		else if (files.has(rowid)) row.media = false;
		const on = taps.get(rowid);
		if (on) row.taps = on.map((t) => ({ mine: t.mine, key: t.mine ? null : keyOf(t.hid), kind: t.kind, emoji: t.emoji }));
		(group ? group.rows : direct).push(row);
	}
	const byTime = (a, b) => a.ms - b.ms;
	for (const g of groups) g.rows.sort(byTime);
	return {
		direct: direct.sort(byTime),
		groups: groups.filter((g) => g.rows.length).map(({ id, name, chats, members, rows }) => ({ id, name, chats, members, rows })),
	};
}

/** Rows of Ask's tapbacks table: [message_id, from_me, handle, contact_name, reaction]. */
export function* tapbackRows(chat) {
	for (const [rowid, taps] of readTapbacks(chat)) {
		for (const t of taps) yield [rowid, t.mine ? 1 : 0, t.mine ? null : (chat.handleId.get(t.hid) ?? null), null, tapWord(t)];
	}
}
