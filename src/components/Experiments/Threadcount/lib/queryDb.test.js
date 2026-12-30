import { describe, it, expect } from "vitest";
import { checkSql, countWord, samePerson, createQueryDb, loadSqlite } from "./queryDb.js";
import { openChat, queryRows, chatMemberRows, tapbackRows, localTimestamp } from "./chatdb.js";
import { makeDb, sqlite, CHAT_SCHEMA, toAppleNs, attributedBody } from "./testDb.js";

describe("checkSql", () => {
	it("lets one SELECT or WITH through, trailing semicolon and all", () => {
		expect(checkSql("SELECT 1")).toBeNull();
		expect(checkSql("  with x as (select 1) select * from x;  ")).toBeNull();
		expect(checkSql("SELECT ';' AS semi -- trailing; comment")).toBeNull();
	});

	it("stops more than one statement, and anything that isn't a SELECT", () => {
		expect(checkSql("SELECT 1; DELETE FROM messages")).toMatch(/one statement/);
		expect(checkSql("DELETE FROM messages")).toMatch(/Only SELECT/);
		expect(checkSql("PRAGMA query_only = 0")).toMatch(/Only SELECT/);
		expect(checkSql("/* hi */ ATTACH 'x' AS y")).toMatch(/Only SELECT/);
		expect(checkSql("   ")).toMatch(/no query/);
	});
});

describe("countWord", () => {
	it("counts whole words and phrases, ignoring case", () => {
		expect(countWord("Love you, love! Lovely loves", "love")).toBe(2);
		expect(countWord("I love you. I LOVE   you", "love you")).toBe(2);
		expect(countWord("café au lait, cafés", "café")).toBe(1);
		expect(countWord("a.b a+b", "a+b")).toBe(1);
		expect(countWord(null, "x")).toBe(0);
		expect(countWord("x", "")).toBe(0);
	});
});

describe("samePerson", () => {
	it("matches any spelling of a number", () => {
		expect(samePerson("+16043134788", "604-313-4788")).toBe(true);
		expect(samePerson("+16043134788", "(604) 313 4789")).toBe(false);
		expect(samePerson("Sam@Example.com", "sam@example.com")).toBe(true);
		expect(samePerson(null, "")).toBe(false);
	});
});

describe.skipIf(!sqlite)("queryRows", () => {
	it("turns chat.db into the table the model sees", () => {
		const t0 = new Date(2024, 0, 10, 15, 4, 5).getTime();
		const { bytes } = makeDb((db) => {
			db.exec(CHAT_SCHEMA);
			db.exec(`INSERT INTO handle (ROWID, id, service) VALUES (1, '+16043134788', 'iMessage'), (2, 'sam@example.com', 'iMessage');
				INSERT INTO chat (ROWID, guid, style, display_name) VALUES (1, 'a', 45, NULL), (2, 'b', 43, 'Climbing');
				INSERT INTO chat_handle_join VALUES (1, 1), (2, 1), (2, 2);`);
			const m = db.prepare("INSERT INTO message (ROWID, guid, text, attributedBody, handle_id, date, is_from_me, associated_message_type, cache_has_attachments, service) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
			const j = db.prepare("INSERT INTO chat_message_join (chat_id, message_id) VALUES (?, ?)");
			m.run(1, "g1", "hi", null, 1, toAppleNs(t0), 0, 0, 0, "iMessage"); j.run(1, 1);
			m.run(2, "g2", null, attributedBody("love you"), 0, toAppleNs(t0 + 1000), 1, 0, 1, "iMessage"); j.run(1, 2);
			m.run(3, "g3", null, null, 0, toAppleNs(t0 + 2000), 1, 2000, 0, "iMessage"); j.run(1, 3); // tapback
			m.run(4, "g4", "send", null, 2, toAppleNs(t0 + 3000), 0, 0, 0, "SMS"); j.run(2, 4);
			m.run(5, "g5", "ok", null, 0, toAppleNs(t0 + 4000), 1, 0, 0, "iMessage"); j.run(2, 5);
		});
		const chat = openChat(bytes);
		expect([...queryRows(chat)]).toEqual([
			[1, "2024-01-10 15:04:05", 0, "hi", 0, "+16043134788", null, 1, 0, null, "iMessage"],
			[2, "2024-01-10 15:04:06", 1, "love you", 1, "+16043134788", null, 1, 0, null, "iMessage"],
			[4, "2024-01-10 15:04:08", 0, "send", 0, "sam@example.com", null, 2, 1, "Climbing", "SMS"],
			[5, "2024-01-10 15:04:09", 1, "ok", 0, null, null, 2, 1, "Climbing", "iMessage"],
		]);
		expect(chatMemberRows(chat)).toEqual([[1, "+16043134788"], [2, "+16043134788"], [2, "sam@example.com"]]);
		expect([...tapbackRows(chat)]).toEqual([]); // the one here is on nothing
		expect(localTimestamp(t0)).toBe("2024-01-10 15:04:05");
	});
});

// SQLite's WebAssembly build is a dependency of the page; where it isn't
// installed (it was added without a registry to install it from), these skip.
const sqlite3 = await loadSqlite().catch(() => null);

describe.skipIf(!sqlite3)("createQueryDb", () => {
	const rows = [
		[1, "2019-05-01 09:00:00", 0, "hey, love the plan", 0, "+16043134788", null, 1, 0, null, "iMessage"],
		[2, "2019-05-01 09:05:00", 1, "Love you! love you", 0, "+16043134788", null, 1, 0, null, "iMessage"],
		[3, "2024-02-02 20:00:00", 1, "love", 0, "sam@example.com", null, 2, 0, null, "iMessage"],
	];
	const q = () => createQueryDb(sqlite3, { rows, members: [[1, "+16043134788"], [2, "sam@example.com"]] });

	it("answers the questions the examples ask", () => {
		const db = q();
		expect(db.count).toBe(3);
		const first = db.run("SELECT sent_at, text FROM messages WHERE same_person(handle, '604-313-4788') AND is_group = 0 ORDER BY sent_at LIMIT 1");
		expect(first).toMatchObject({ columns: ["sent_at", "text"], rows: [["2019-05-01 09:00:00", "hey, love the plan"]], truncated: false });
		const said = db.run("SELECT SUM(count_word(text, 'love')) AS times FROM messages WHERE is_from_me = 1 AND selected_person(handle)", { selected: ["6043134788"] });
		expect(said.rows).toEqual([[2]]);
		expect(db.run("SELECT COUNT(*) FROM messages WHERE selected_person(handle)").rows).toEqual([[0]]);
	});

	it("keeps tapbacks, with names", () => {
		const db = createQueryDb(sqlite3, { rows, tapbacks: [[2, 0, "+16043134788", null, "laugh"], [1, 1, null, null, "love"]] });
		db.setNames([["6043134788", "Ana Lee"]]);
		expect(db.run("SELECT t.contact_name, m.text, t.reaction FROM tapbacks t JOIN messages m ON m.id = t.message_id ORDER BY m.id").rows).toEqual([[null, "hey, love the plan", "love"], ["Ana Lee", "Love you! love you", "laugh"]]);
	});

	it("fills in names from contacts", () => {
		const db = q();
		db.setNames([["6043134788", "Ana Lee"]]);
		expect(db.run("SELECT DISTINCT contact_name FROM messages ORDER BY 1").rows).toEqual([[null], ["Ana Lee"]]);
		expect(db.run("SELECT contact_name FROM chat_members WHERE chat_id = 1").rows).toEqual([["Ana Lee"]]);
	});

	it("knows the picked group, and what the page calls it", () => {
		const group = [4, "2024-03-01 10:00:00", 1, "in", 0, null, null, 7, 1, null, "iMessage"];
		const db = createQueryDb(sqlite3, { rows: [...rows, group] });
		db.setNames([], [[7, "Ana, Sam + 1"], [1, "not a group"]]);
		expect(db.run("SELECT text, group_name FROM messages WHERE selected_group(chat_id)", { selectedChats: [7, 8] }).rows).toEqual([["in", "Ana, Sam + 1"]]);
		expect(db.run("SELECT COUNT(*) FROM messages WHERE group_name IS NOT NULL").rows).toEqual([[1]]);
		expect(db.run("SELECT COUNT(*) FROM messages WHERE selected_group(chat_id)").rows).toEqual([[0]]);
	});

	it("refuses to write, and caps long results", () => {
		const db = q();
		expect(() => db.run("DELETE FROM messages")).toThrow(/Only SELECT/);
		expect(() => db.run("WITH x AS (SELECT 1) DELETE FROM messages")).toThrow();
		expect(db.run("SELECT COUNT(*) FROM messages").rows).toEqual([[3]]);
		const capped = db.run("SELECT * FROM messages", { maxRows: 2 });
		expect(capped.rows).toHaveLength(2);
		expect(capped.truncated).toBe(true);
		expect(() => db.run("SELECT nope FROM messages")).toThrow(/nope/);
	});
});
