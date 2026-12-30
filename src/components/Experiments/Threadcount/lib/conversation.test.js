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
const talk = conversation(rows, ["a", "a2"]);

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
		expect(locate(rows, [{ id: 3, text: "it's tomorrow" }, { id: 5, text: "not this" }, { id: 99, text: "x" }])).toEqual([[3, "a2"]]);
	});
});
