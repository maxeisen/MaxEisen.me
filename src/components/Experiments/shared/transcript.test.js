import { describe, it, expect } from "vitest";
import { applyReading, transcriptText, confidenceBand } from "./transcript.js";

describe("applyReading", () => {
	it("appends each clip's text as its own segment", () => {
		let s = applyReading([], { text: "hel", confidence: 0.9 });
		s = applyReading(s, { text: "lo", confidence: 0.3 });
		expect(s).toEqual([{ text: "hel", confidence: 0.9 }, { text: "lo", confidence: 0.3 }]);
		expect(transcriptText(s)).toBe("hello");
	});

	it("applies backspaces across segment boundaries before adding text", () => {
		const start = [{ text: "ab", confidence: 1 }, { text: "cd", confidence: 0.5 }];
		const s = applyReading(start, { text: "X", backspaces: 3, confidence: 0.6 });
		expect(transcriptText(s)).toBe("aX");
		expect(s).toEqual([{ text: "a", confidence: 1 }, { text: "X", confidence: 0.6 }]);
	});

	it("doesn't go past the start of the transcript", () => {
		expect(applyReading([{ text: "hi", confidence: 1 }], { backspaces: 10 })).toEqual([]);
	});

	it("counts an emoji as one character when deleting", () => {
		expect(transcriptText(applyReading([{ text: "ok👍", confidence: 1 }], { backspaces: 1 }))).toBe("ok");
	});

	it("leaves the input list alone", () => {
		const start = [{ text: "abc", confidence: 1 }];
		applyReading(start, { backspaces: 1, text: "z" });
		expect(start).toEqual([{ text: "abc", confidence: 1 }]);
	});

	it("adds nothing for an empty reading", () => {
		expect(applyReading([], { text: "", confidence: 0 })).toEqual([]);
	});
});

describe("confidenceBand", () => {
	it("splits at 0.4 and 0.7", () => {
		expect([0, 0.39, 0.4, 0.69, 0.7, 1].map(confidenceBand)).toEqual(["low", "low", "mid", "mid", "high", "high"]);
	});
});
