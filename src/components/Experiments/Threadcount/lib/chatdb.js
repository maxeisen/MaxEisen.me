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
 * @param {Uint8Array} bytes  chat.db (or sms.db)
 * @param {{ wal?: Uint8Array, onStage?: (stage: string) => void }} [opts]
 * @returns {{
 *   date: Float64Array, fromMe: Uint8Array, handle: Int32Array,
 *   handles: { key: string, ids: string[] }[],
 *   reactions: number, inGroups: number,
 * }}
 */
export function readMessages(bytes, { wal = null, onStage = () => {} } = {}) {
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

	onStage("Reading contacts and chats");
	// Handles, merged by key: an iMessage and an SMS handle for one number
	// are one person here.
	const handles = [];
	const byKey = new Map();
	const handleIndex = new Map(); // handle ROWID → index into handles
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
	}

	// Each chat's other people; a chat with exactly one is 1:1.
	const chatPeople = new Map();
	for (const [chatId, handleId] of db.rows("chat_handle_join", ["chat_id", "handle_id"])) {
		const i = handleIndex.get(handleId);
		if (i === undefined) continue;
		let set = chatPeople.get(chatId);
		if (!set) chatPeople.set(chatId, (set = new Set()));
		set.add(i);
	}
	const chatOf = new Map(); // message ROWID → chat ROWID
	for (const [chatId, messageId] of db.rows("chat_message_join", ["chat_id", "message_id"])) {
		if (!chatOf.has(messageId)) chatOf.set(messageId, chatId);
	}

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
		const people = chatId === undefined ? null : chatPeople.get(chatId);
		if (people && people.size === 1) h = people.values().next().value;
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
