import { describe, it, expect } from "vitest";
import { standing, tally, HAHA, LOVE } from "./tapbacks.js";
import { buildAwards, groupList, ME } from "./group.js";
import { groupCards } from "./groupCards.js";
import { buildGroupQuiz, ROUNDS } from "./quiz.js";
import { buildStory } from "./story.js";
import { makeDemo } from "./demo.js";
import { openChat, wordRows, tapbackRows } from "./chatdb.js";
import { sqlite, makeDb, CHAT_SCHEMA, toAppleNs } from "./testDb.js";

const at = (y, m, d, h = 12, mi = 0) => +new Date(y, m - 1, d, h, mi);
const NOW = at(2026, 12, 30, 15);
const tap = (key, kind) => ({ mine: key === null, key, kind, emoji: null });

describe("standing", () => {
	const t = (ms, type, target = "p:0/G", who = "a") => ({ ms, type, target, who });
	const kinds = (list) => standing(list).map((x) => [x.guid, x.kind]);
	it("replaces, takes back, and ignores a late removal of one already replaced", () => {
		expect(kinds([t(1, 2000), t(2, 2003)])).toEqual([["G", 3]]);
		expect(kinds([t(1, 2000), t(2, 3000)])).toEqual([]);
		expect(kinds([t(3, 3000), t(1, 2000), t(2, 2003)])).toEqual([["G", 3]]);
	});
	it("reads both ways of naming a message, and keeps people apart", () => {
		expect(kinds([t(1, 2001, "bp:X"), t(2, 2001, "p:1/Y", "b"), t(3, 2001, "p:1/Y", "c")])).toEqual([["X", 1], ["Y", 1], ["Y", 1]]);
	});
	it("tallies who left what", () => {
		expect(tally([tap("a", LOVE), tap("b", HAHA), tap(null, HAHA)], (k) => k.toUpperCase())).toEqual([{ emoji: "😂", count: 2, who: "B, You" }, { emoji: "❤️", count: 1, who: "A" }]);
	});
});

describe("buildAwards", () => {
	const who = new Map([["a", 0], ["a@x.co", 0], ["b", 1], ["c", 2]]);
	const m = (ms, key, taps) => ({ id: ms, ms, mine: key === null, key, text: "x", media: false, ...(taps ? { taps } : {}) });
	const rows = [
		m(at(2026, 1, 1, 9), "a", [tap("b", HAHA), tap("a@x.co", HAHA), tap(null, LOVE)]),
		m(at(2026, 1, 1, 9, 1), null),
		m(at(2026, 1, 2, 2), "a@x.co"),
		m(at(2026, 1, 2, 2, 5), "b", [tap(null, HAHA)]),
		m(at(2026, 1, 5, 9), "b"),
	];
	const s = buildAwards({ members: ["a", "b", "c"], rows }, who, { now: NOW });

	it("counts one person across their handles, and members who never wrote", () => {
		expect(s.sent).toEqual([[0, 2], [1, 2], [ME, 1], [2, 0]]);
		expect(s.quietest).toEqual({ who: 2, count: 0 });
	});
	it("doesn't count reacting to yourself", () => {
		expect(s.laughs).toEqual([[0, 1], [1, 1]]);
		expect(s.loves).toEqual([[0, 1]]);
		expect(s.gave).toEqual([[ME, 2], [1, 1]]);
		expect(s.hit).toMatchObject({ who: 0, count: 2 });
	});
	it("credits conversations to who started them", () => {
		expect(s.starts).toEqual([[0, 2], [1, 1]]);
		expect(s.kills).toEqual([]); // nobody has enough messages for a rate
	});
});

describe("the sample group", () => {
	const demo = makeDemo(NOW);
	const [group] = demo.groups;
	const who = new Map(demo.data.handles.map((h, i) => [h.key, i]));
	const s = buildAwards(group, who, { now: NOW });
	const nameOf = (p) => (p === ME ? "You" : demo.cards[p].name);

	it("wins every award, and not all by one person", () => {
		const cards = groupCards(s, { nameOf, group: "Saturday Crew", now: NOW });
		expect(cards.map((c) => c.id)).toEqual(["began", "peak", "main", "starter", "killer", "late", "comedian", "loved", "hype", "fan", "hit", "lurker", "all"]);
		const by = Object.fromEntries(cards.map((c) => [c.id, c.big]));
		expect(by).toMatchObject({ main: "Maya Okafor", late: "Jordan Reyes", comedian: "Jordan Reyes", hype: "Priya Shah", lurker: "Sam Lindqvist" });
	});

	it("keeps names and words out of a picture made without them", () => {
		const text = JSON.stringify(groupCards(s, { nameOf: (p) => (p === ME ? "You" : "Someone"), now: NOW }).map(({ quote, ...rest }) => rest));
		for (const name of ["Maya", "Jordan", "Priya", "Sam", "Saturday Crew", "plan"]) expect(text).not.toContain(name);
	});

	it("makes a quiz with the right answer among up to four", () => {
		const quiz = buildGroupQuiz(group.rows, who);
		expect(quiz).toHaveLength(ROUNDS);
		for (const q of quiz) {
			expect(q.choices).toContain(q.answer);
			expect(new Set(q.choices).size).toBe(q.choices.length);
			if (q.kind === "who") expect(q.choices).toHaveLength(4);
		}
	});

	it("lists groups by size", () => {
		expect(groupList([{ id: 1, name: null, members: ["a"], rows: [] }, group])[0]).toMatchObject({ id: group.id, count: group.rows.length });
	});
});

it("counts Haha tapbacks one-on-one", () => {
	const rows = [{ ms: at(2026, 1, 1), mine: true, key: "a", text: "x", taps: [tap("a", HAHA)] }, { ms: at(2026, 1, 2), mine: false, key: "a", text: "y", taps: [tap("a", HAHA), tap(null, HAHA)] }];
	expect(buildStory(rows, ["a"], { now: NOW }).laughs).toEqual({ mine: 1, theirs: 1 });
});

describe.skipIf(!sqlite)("groups in chat.db", () => {
	it("joins a group's chats, keeps lookalikes apart, and puts tapbacks on their messages", () => {
		const { bytes } = makeDb((db) => {
			db.exec(CHAT_SCHEMA);
			db.exec(`INSERT INTO handle (ROWID, id, service) VALUES (1, '+16045550123', 'iMessage'), (2, 'sam@example.com', 'iMessage'), (3, '+16045550123', 'SMS'), (4, '+16045550199', 'iMessage');
				INSERT INTO chat (ROWID, guid, display_name, group_id) VALUES (1, 'a', 'Crew', 'G1'), (2, 'b', 'Crew', 'G2'), (3, 'c', 'Surprise party', 'G3'), (4, 'd', 'Crew!', 'G1');
				INSERT INTO chat_handle_join VALUES (1, 1), (1, 2), (2, 3), (2, 2), (3, 1), (3, 2), (4, 1), (4, 2), (4, 4);`);
			const m = db.prepare("INSERT INTO message (ROWID, guid, text, handle_id, date, is_from_me, associated_message_type, associated_message_guid, associated_message_emoji) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
			const j = db.prepare("INSERT INTO chat_message_join (chat_id, message_id) VALUES (?, ?)");
			const put = (id, chat, text, handle, mine, type = 0, target = null, emoji = null) => {
				m.run(id, `M${id}`, text, handle, toAppleNs(at(2024, 1, 1) + id * 1000), mine, type, target, emoji);
				j.run(chat, id);
			};
			put(1, 1, "one", 1, 0);
			put(2, 2, "two", 3, 0);
			put(3, 3, "shh", 2, 0);
			put(4, 4, "four", 0, 1);
			put(5, 1, null, 2, 0, 2000, "p:0/M1");
			put(6, 1, null, 2, 0, 2006, "p:0/M1", "🔥");
			put(7, 1, null, 0, 1, 2003, "bp:M1");
			put(8, 1, null, 1, 0, 2001, "p:0/M4");
			put(9, 1, null, 1, 0, 3001, "p:0/M4");
		});
		const chat = openChat(bytes);
		const { direct, groups } = wordRows(chat);
		expect(direct).toEqual([]);
		expect(groups.map((g) => [g.name, g.members.length, g.rows.map((r) => r.text)])).toEqual([["Surprise party", 2, ["shh"]], ["Crew!", 3, ["one", "two", "four"]]]);
		const crew = groups[1].rows;
		expect(crew.map((r) => r.key)).toEqual(["6045550123", "6045550123", null]);
		expect(crew[0].taps).toEqual([{ mine: false, key: "sam@example.com", kind: 6, emoji: "🔥" }, { mine: true, key: null, kind: 3, emoji: null }]);
		expect(crew[2].taps).toBeUndefined();
		expect([...tapbackRows(chat)]).toEqual([[1, 0, "sam@example.com", null, "🔥"], [1, 1, null, null, "laugh"]]);
	});
});
