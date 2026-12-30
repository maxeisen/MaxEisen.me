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
 * One-on-one messages with their words, oldest first, for the story and the
 * conversation: the same messages readMessages() gives a handle to.
 *
 * @param {ReturnType<typeof openChat>} chat
 * @returns {{ id: number, ms: number, mine: boolean, key: string, text: string | null, media: boolean }[]}
 */
export function storyRows({ db, handles, handleIndex, chatMembers, chatOf }) {
	const out = [];
	const cols = ["rowid", "date", "is_from_me", "handle_id", "associated_message_type", "item_type", "text", "attributedBody", "cache_has_attachments"];
	for (const [rowid, date, mine, hid, assoc, itemType, text, body, attachments] of db.rows("message", cols)) {
		if (assoc || itemType) continue;
		const ms = appleDateToMs(date);
		if (ms === null) continue;
		const members = chatMembers.get(chatOf.get(rowid));
		let h;
		if (members) h = members.size === 1 ? handleIndex.get(members.values().next().value) : undefined;
		else if (hid) h = handleIndex.get(hid);
		if (h === undefined) continue;
		out.push({ id: rowid, ms, mine: !!mine, key: handles[h].key, text: messageText(text, body), media: !!attachments });
	}
	return out.sort((a, b) => a.ms - b.ms);
}
