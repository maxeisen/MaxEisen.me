import { describe, it, expect } from "vitest";
import { buildQuiz, ROUNDS } from "./quiz.js";
import { buildStory, words, yourWords, topEmoji, isLaugh, isLove } from "./story.js";
import { storyCards, span, duoType, chapters } from "./storyCards.js";
import { makeDemo } from "./demo.js";
import { wrap } from "./shareImage.js";
import { openChat, wordRows, readMessages } from "./chatdb.js";
import { groupPeople } from "./vcard.js";
import { sqlite, makeDb, CHAT_SCHEMA, toAppleNs, attributedBody } from "./testDb.js";

const at = (y, m, d, h = 12, mi = 0) => +new Date(y, m - 1, d, h, mi);
const row = (ms, mine, text = "hey", key = "a") => ({ ms, mine, key, text });
const NOW = at(2026, 12, 30, 15);

describe("buildStory", () => {
	const rows = [
		row(at(2024, 1, 1, 9), false, "is this you?"),
		row(at(2024, 1, 1, 9, 5), true, "it's me"),
		row(at(2024, 1, 1, 10), true, "not theirs", "b"),
		row(at(2024, 1, 11, 9), true, "still there?"),
		row(at(2024, 1, 11, 20), false, "yes"),
		row(at(2025, 12, 30, 2), false, null),
		row(at(2025, 12, 30, 2, 1), true, "late one"),
	];
	const s = buildStory(rows, ["a"], { now: NOW });

	it("counts only that person's messages", () => {
		expect([s.total, s.sent, s.received]).toEqual([6, 3, 3]);
		expect(s.first).toEqual({ ms: rows[0].ms, mine: false, text: "is this you?" });
		expect(buildStory(rows, ["nobody"])).toBeNull();
	});

	it("keeps the id of each message it points to", () => {
		const withIds = rows.map((r, i) => ({ ...r, id: 100 + i }));
		const t = buildStory(withIds, ["a"], { now: NOW });
		expect(t.first.id).toBe(100);
		expect(t.biggestDay.id).toBe(100);
		expect(t.streak.id).toBe(100); // the first day you both wrote
		expect(t.silence.id).toBe(105); // the one that broke it
		expect(t.onThisDay.id).toBe(106); // the one quoted, not the wordless one before it
		const run = [1, 2, 3, 4, 5].map((n) => ({ ...row(at(2026, 1, 1, 9, n), true), id: n }));
		expect(buildStory(run, ["a"], { now: NOW }).inARow).toMatchObject({ count: 5, id: 1 });
	});

	it("starts a conversation after eight quiet hours", () => {
		expect(s.starts).toEqual({ mine: 1, theirs: 3 });
	});

	it("finds the longest silence and who broke it", () => {
		expect(s.silence.start).toBe(at(2024, 1, 11, 20));
		expect(s.silence.brokenByMe).toBe(false);
	});

	it("keeps empty months, and finds the busiest", () => {
		expect(s.months).toHaveLength(24);
		expect(s.busiest.count).toBe(4);
		expect(s.busiest.date.getMonth()).toBe(0);
	});

	it("looks back at today's date in earlier years", () => {
		expect(s.onThisDay).toEqual({ year: 2025, count: 2, sample: { mine: true, text: "late one" } });
		expect(s.lateNight).toBe(2);
	});
});

describe("words", () => {
	it("drops links and evens out apostrophes", () => {
		expect(words("Don’t open https://a.co/x?y Café")).toEqual(["don't", "open", "café"]);
	});

	it("keeps what both say and others don't, once per joke", () => {
		const ours = [0, 1, 2, 3, 4, 5].map((i) => row(i, i % 2 === 0, "soup emergency at home"));
		ours.push(...[6, 7, 8, 9].map((i) => row(i, true, "monologue")));
		const others = Array.from({ length: 200 }, (_, i) => row(i, true, "at home again", "b"));
		const found = yourWords(ours, others).map((w) => w.phrase);
		expect(found[0]).toMatch(/soup|emergency/);
		expect(found).toHaveLength(1);
		expect(yourWords(ours, [])).toEqual([]);
	});

	it("counts emoji whole", () => {
		expect(topEmoji([row(1, true, "👍🏽 ❤️ 👍🏽 7")])).toEqual([{ emoji: "👍🏽", count: 2 }, { emoji: "❤️", count: 1 }]);
	});
});

describe("storyCards", () => {
	const { rows, cards } = makeDemo(NOW);
	const story = buildStory(rows, cards[0].keys, { now: NOW });

	it("leaves the name and message text out of everything but quote and chips", () => {
		const shared = storyCards(story, { now: NOW }).map(({ quote, chips, ...rest }) => rest);
		const text = JSON.stringify(shared);
		expect(text).not.toContain("Maya");
		expect(text).not.toContain("mug");
		expect(text).not.toContain("soup");
		expect(JSON.stringify(storyCards(story, { name: "Maya", now: NOW }))).toContain("Maya");
	});

	it("copes with a single message", () => {
		const one = buildStory([row(at(2026, 12, 1), true, null)], ["a"], { now: NOW });
		expect(storyCards(one, { now: NOW }).map((c) => c.id)).toEqual(["first", "total"]);
	});

	it("words a span", () => {
		expect([span(0), span(40 * 86_400_000), span(800 * 86_400_000)]).toEqual(["1 day", "1 month", "2 years"]);
	});
});

describe("laughs, love and runs", () => {
	it("knows a laugh and a love you", () => {
		expect(["hahaha", "LOL ok", "ahahah", "lmao", "😂"].every(isLaugh)).toBe(true);
		expect(["what", "lollipop", "Shah", "hat", null].some(isLaugh)).toBe(false);
		expect(["Love you!", "ok love u", "I love you ❤️", "ily"].every(isLove)).toBe(true);
		expect(["I'd love you to come", "would love you there", "love you to call", "family", "love your hat"].some(isLove)).toBe(false);
	});

	it("credits a laugh to the message before it, and counts runs inside a conversation", () => {
		const s = buildStory(
			[row(at(2026, 1, 1, 9), true), row(at(2026, 1, 1, 9, 1), false, "haha"), row(at(2026, 1, 1, 9, 2), false, "lol"), row(at(2026, 1, 1, 9, 3), false, "love you"), row(at(2026, 1, 3), false)],
			["a"],
			{ now: NOW },
		);
		expect(s.laughs).toEqual({ mine: 1, theirs: 0 });
		expect(s.inARow).toMatchObject({ count: 3, mine: false });
		expect(s.love).toEqual({ first: { ms: at(2026, 1, 1, 9, 3), mine: false }, count: 1 });
		expect(s.biggestDay).toEqual({ ms: at(2026, 1, 1, 0), count: 4 });
	});
});

describe("duoType and chapters", () => {
	const base = { total: 1000, sent: 500, received: 500, lateNight: 0, streak: { days: 5 }, silence: { days: 3 }, laughs: { mine: 0, theirs: 0 }, reply: { mine: { count: 50, median: 9e6 }, theirs: { count: 50, median: 9e6 } } };
	it("goes with the strongest trait, or steady", () => {
		expect(duoType(base).big).toBe("The Steady Ones");
		expect(duoType({ ...base, lateNight: 300 }).big).toBe("The Night Owls");
		expect(duoType({ ...base, lateNight: 110, streak: { days: 200 } }).big).toBe("The Every-Dayers");
	});
	it("names each year once", () => {
		const list = chapters([[2020, 5], [2021, 90], [2022, 3], [2023, 40]].map(([year, count]) => ({ year, count })));
		expect(list.map((c) => c.label)).toEqual(["2020 · The beginning", "2021 · The big one", "2022 · The quiet one", "2023 · The latest"]);
	});
});

describe("buildQuiz", () => {
	const line = (i, mine, text) => row(at(2020 + (i % 5), 3, 1 + i), mine, text);
	const letters = (i) => String.fromCharCode(97 + i).repeat(3);
	const rows = Array.from({ length: 20 }, (_, i) => line(i, i % 2 === 0, `this is message ${letters(i)}`));
	it("asks about both sides evenly, with the right year among the choices", () => {
		const quiz = buildQuiz(rows, ["a"], () => 0.3);
		expect(quiz).toHaveLength(ROUNDS);
		expect(quiz.filter((q) => q.who === -1)).toHaveLength(ROUNDS / 2);
		const years = quiz.filter((q) => q.kind === "year");
		expect(years.length).toBeGreaterThan(0);
		for (const q of years) expect(q.choices).toContain(new Date(q.ms).getFullYear());
	});
	it("skips codes, links and what both have said, and needs enough to play", () => {
		const bad = [true, false].flatMap((mine) => ["your code is 123456 ok", "look at this https://a.co now", "we both said this once"].map((t, i) => line(i, mine, t)));
		expect(buildQuiz(bad, ["a"])).toEqual([]);
		expect(buildQuiz(makeDemo(NOW).rows, makeDemo(NOW).cards[0].keys)).toHaveLength(ROUNDS);
	});
});

describe("makeDemo", () => {
	const demo = makeDemo(NOW);

	it("is the same every time, in order, and never in the future", () => {
		expect(makeDemo(NOW).rows).toEqual(demo.rows);
		expect(demo.rows.every((r, i) => r.ms <= NOW && (!i || r.ms >= demo.rows[i - 1].ms))).toBe(true);
		expect(demo.data.date.at(-1)).toBeLessThanOrEqual(NOW);
	});

	it("names everyone and tells a full story", () => {
		expect(groupPeople(demo.data.handles, demo.cards).people.every((p) => p.named)).toBe(true);
		const story = buildStory(demo.rows, demo.cards[0].keys, { now: NOW });
		const ids = storyCards(story, { now: NOW }).map((c) => c.id);
		for (const id of ["first", "chapters", "balance", "reply", "laughs", "busiest", "silence", "hours", "words", "streak", "love", "type", "total"]) expect(ids).toContain(id);
	});
});

describe("wrap", () => {
	const measure = (t) => t.length;
	it("wraps, breaks long words and marks what it cut", () => {
		expect(wrap("one two three", measure, 7)).toEqual(["one two", "three"]);
		expect(wrap("abcdefghij", measure, 4)).toEqual(["abcd", "efgh", "ij"]);
		expect(wrap("one two three", measure, 7, 1)).toEqual(["one tw…"]);
	});
});

describe.skipIf(!sqlite)("wordRows", () => {
	it("reads the words of the one-on-one messages readMessages() counts", () => {
		const { bytes } = makeDb((db) => {
			db.exec(CHAT_SCHEMA);
			db.exec(`INSERT INTO handle (ROWID, id, service) VALUES (1, '+16045550123', 'iMessage'), (2, 'sam@example.com', 'iMessage');
				INSERT INTO chat (ROWID, guid) VALUES (1, 'one'), (2, 'group');
				INSERT INTO chat_handle_join VALUES (1, 1), (2, 1), (2, 2);`);
			const add = db.prepare("INSERT INTO message (ROWID, guid, text, attributedBody, handle_id, date, is_from_me, associated_message_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
			const join = db.prepare("INSERT INTO chat_message_join (chat_id, message_id) VALUES (?, ?)");
			const put = (id, chat, text, body, handle, ms, mine, assoc = 0) => {
				add.run(id, `m${id}`, text, body, handle, toAppleNs(ms), mine, assoc);
				if (chat) join.run(chat, id);
			};
			put(1, 1, null, attributedBody("second"), 1, at(2024, 1, 2), 0);
			put(2, 1, "first", null, 0, at(2024, 1, 1), 1);
			put(3, 2, "in the group", null, 2, at(2024, 1, 3), 0);
			put(4, 1, "Loved “first”", null, 1, at(2024, 1, 4), 0, 2000);
			put(5, null, "no chat", null, 2, at(2024, 1, 5), 0);
		});
		const { direct: rows, groups } = wordRows(openChat(bytes));
		expect(groups).toMatchObject([{ id: 2, name: null, members: ["6045550123", "sam@example.com"], rows: [{ id: 3, key: "sam@example.com", text: "in the group" }] }]);
		expect(rows.map((r) => [r.key, r.mine, r.text])).toEqual([
			["6045550123", true, "first"],
			["6045550123", false, "second"],
			["sam@example.com", false, "no chat"],
		]);
		expect(rows).toHaveLength(readMessages(bytes).handle.filter((h) => h >= 0).length);
	});
});
