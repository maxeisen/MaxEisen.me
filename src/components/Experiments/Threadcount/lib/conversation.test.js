import { describe, it, expect } from "vitest";
import { conversation, finder, highlight, locate, monthStarts, search, stretch } from "./conversation.js";

const at = (y, m, d, h = 12, mi = 0) => +new Date(y, m - 1, d, h, mi);
const rows = [
	{ id: 1, ms: at(2024, 1, 31, 23, 58), mine: true, key: "a", text: "Don’t go (yet)", media: false },
	{ id: 2, ms: at(2024, 1, 31, 23, 59), mine: true, key: "a", text: null, media: true },
	{ id: 3, ms: at(2024, 2, 1, 0, 1), mine: true, key: "a2", text: "it's tomorrow", media: false },
	{ id: 4, ms: at(2024, 2, 1, 0, 2), mine: false, key: "b", text: "someone else", media: false },
	{ id: 5, ms: at(2024, 4, 1), mine: false, key: "a", text: "DON'T GO", media: false },
];
const talk = conversation(rows.filter((r) => r.key !== "b"));

describe("conversation", () => {
	it("is one person's messages, across their handles", () => {
		expect(talk.ids).toEqual([1, 2, 3, 5]);
		expect([...talk.mine]).toEqual([1, 1, 1, 0]);
		expect([...talk.media]).toEqual([0, 1, 0, 0]);
	});

	it("breaks at midnight and between senders", () => {
		const s = stretch(talk, 0, 4);
		expect(s.map((m) => m.newDay)).toEqual([true, false, true, true]);
		expect(s.map((m) => m.endsCluster)).toEqual([false, true, true, true]);
		expect(stretch(talk, 1, 2)[0].newDay).toBe(false); // the same wherever the window starts
	});

	it("starts a cluster with each sender in a group", () => {
		const g = conversation([1, 2, 3].map((id) => ({ id, ms: at(2024, 1, 1, 9, id), mine: false, key: id < 3 ? "a" : "b", text: "x", media: false, ...(id === 2 ? { taps: [{ mine: true }] } : {}) })), { group: true });
		const s = stretch(g, 0, 3);
		expect(s.map((m) => [m.from, m.startsCluster, m.endsCluster])).toEqual([["a", true, false], ["a", false, true], ["b", true, true]]);
		expect(s.map((m) => m.taps?.length ?? 0)).toEqual([0, 1, 0]);
	});

	it("lists only months with messages", () => {
		expect(monthStarts(talk.ms).map((m) => [m.key, m.index])).toEqual([["2024-01", 0], ["2024-02", 2], ["2024-04", 3]]);
	});
});

describe("search", () => {
	it("ignores case, apostrophe style and regex characters", () => {
		expect(search(talk.texts, "don't go")).toEqual([0, 3]);
		expect(search(talk.texts, "(yet)")).toEqual([0]);
		expect(search(talk.texts, "  ")).toEqual([]);
		expect(finder("")).toBeNull();
	});

	it("marks every match and keeps the rest", () => {
		expect(highlight("go, go!", "go")).toEqual([{ text: "go", hit: true }, { text: ", ", hit: false }, { text: "go", hit: true }, { text: "!", hit: false }]);
	});
});

describe("locate", () => {
	it("finds a message only if its words match", () => {
		expect(locate({ direct: rows, groups: [{ id: 9, rows: [{ id: 6, text: null, taps: [{ kind: 0 }] }] }] }, [{ id: 3, text: "it's tomorrow" }, { id: 5, text: "not this" }, { id: 6, text: null }, { id: 99, text: "x" }])).toEqual([[3, { key: "a2" }], [6, { group: 9, taps: [{ kind: 0 }] }]]);
	});
});
