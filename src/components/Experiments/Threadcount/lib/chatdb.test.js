import { describe, it, expect } from "vitest";
import { readMessages, appleDateToMs, NotMessagesError } from "./chatdb.js";
import { makeDb, sqlite, CHAT_SCHEMA, toAppleNs } from "./testDb.js";

describe("appleDateToMs", () => {
	it("reads both nanosecond and second dates from 2001", () => {
		const ms = Date.UTC(2024, 4, 1, 12);
		expect(appleDateToMs(Number(toAppleNs(ms)))).toBeCloseTo(ms, -1);
		expect(appleDateToMs((ms - Date.UTC(2001, 0, 1)) / 1000)).toBe(ms);
		expect(appleDateToMs(0)).toBeNull();
		expect(appleDateToMs(null)).toBeNull();
	});
});

describe.skipIf(!sqlite)("readMessages", () => {
	const t0 = Date.UTC(2024, 0, 10, 15);
	const min = 60_000;

	function chatDb({ wal = false } = {}) {
		return makeDb(
			(db) => {
				db.exec(CHAT_SCHEMA);
				// Ana has an iMessage handle and an SMS one for the same number.
				db.exec(`INSERT INTO handle (ROWID, id, service) VALUES
					(1, '+14165550100', 'iMessage'), (2, '4165550100', 'SMS'),
					(3, 'ben@example.com', 'iMessage'), (4, '+14165550199', 'iMessage');`);
				db.exec(`INSERT INTO chat (ROWID, guid, style, chat_identifier) VALUES
					(1, 'iMessage;-;+14165550100', 45, '+14165550100'),
					(2, 'SMS;-;4165550100', 45, '4165550100'),
					(3, 'iMessage;-;ben@example.com', 45, 'ben@example.com'),
					(4, 'iMessage;+;chat1', 43, 'chat1');`);
				db.exec(`INSERT INTO chat_handle_join VALUES (1, 1), (2, 2), (3, 3), (4, 3), (4, 4);`);
				const msg = db.prepare(
					"INSERT INTO message (ROWID, guid, text, attributedBody, handle_id, date, is_from_me, item_type, associated_message_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
				);
				const join = db.prepare("INSERT INTO chat_message_join (chat_id, message_id) VALUES (?, ?)");
				// ROWIDs don't follow the dates, to check the output is sorted by date.
				const rows = [
					// [rowid, chat, handle, minutes after t0, fromMe, itemType, assocType, long body?]
					[1, 1, 1, 0, 0, 0, 0, false],
					[2, 1, 1, 5, 1, 0, 0, true], // long body: date and is_from_me sit in overflow
					[3, 1, 1, 6, 0, 0, 2000, false], // a tapback
					[4, 2, 2, 30, 0, 0, 0, false], // Ana over SMS
					[5, 3, 3, 2, 1, 0, 0, false],
					[6, 4, 3, 3, 0, 0, 0, false], // group
					[7, 4, 0, 4, 0, 1, 0, false], // group renamed
					[8, null, 4, 7, 0, 0, 0, false], // no chat row: falls back to its handle
				];
				for (const [rowid, chat, handle, after, mine, item, assoc, long] of rows) {
					msg.run(rowid, `g${rowid}`, long ? "y".repeat(10_000) : "hi", long ? new Uint8Array(30_000) : null, handle, toAppleNs(t0 + after * min), mine, item, assoc);
					if (chat) join.run(chat, rowid);
				}
			},
			{ wal },
		);
	}

	it("keeps real messages, oldest first, each with its 1:1 handle", () => {
		const { bytes } = chatDb();
		const out = readMessages(bytes);
		expect(out.handles.map((h) => h.key)).toEqual(["4165550100", "ben@example.com", "4165550199"]);
		expect(out.handles[0].ids).toEqual(["+14165550100", "4165550100"]);
		expect(out.reactions).toBe(1);
		expect(out.inGroups).toBe(1);
		const minutes = [...out.date].map((d) => Math.round((d - t0) / min));
		expect(minutes).toEqual([0, 2, 3, 5, 7, 30]);
		expect([...out.fromMe]).toEqual([0, 1, 0, 1, 0, 0]);
		expect([...out.handle]).toEqual([0, 1, -1, 0, 2, 0]);
	});

	it("reads a copy taken mid-write, with its -wal", () => {
		const { bytes, wal } = chatDb({ wal: true });
		expect(readMessages(bytes, { wal }).date).toHaveLength(6);
		expect(() => readMessages(bytes)).toThrow(NotMessagesError);
	});

	it("says so when a database isn't Messages'", () => {
		const { bytes } = makeDb((db) => db.exec("CREATE TABLE notes (body TEXT)"));
		expect(() => readMessages(bytes)).toThrow(/not Messages/);
		expect(() => readMessages(new Uint8Array(200))).toThrow(/isn't a database/);
	});
});
