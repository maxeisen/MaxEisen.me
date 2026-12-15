import { describe, it, expect } from "vitest";
import { clipPrompt, parseReading, cleanTaps, decodeTaps, CONTEXT_CHARS } from "./xrayder.js";

const reply = (obj) => JSON.stringify(obj);

describe("cleanTaps", () => {
	it("keeps a pick that is among the candidates", () => {
		expect(cleanTaps([{ keys: ["e", "r", "d"], pick: "r" }])).toEqual([{ keys: ["e", "r", "d"], pick: "r" }]);
	});

	it("replaces a pick outside the candidates with the first candidate", () => {
		// The model can't spell a word the taps don't allow.
		expect(cleanTaps([{ keys: ["q", "w"], pick: "h" }])).toEqual([{ keys: ["q", "w"], pick: "q" }]);
	});

	it("normalizes key names and drops unusable taps", () => {
		expect(cleanTaps([
			{ keys: ["E", " ", "⌫", "Enter"], pick: " " },
			{ keys: ["123", "🙂"] },
			"x",
			{ keys: "g/h", pick: "h" },
		])).toEqual([
			{ keys: ["e", "space", "backspace", "return"], pick: "space" },
			{ keys: ["g", "h"], pick: "h" },
		]);
	});
});

describe("decodeTaps", () => {
	const t = (...picks) => picks.map((pick) => ({ keys: [pick], pick }));

	it("spells the picks, with space and return", () => {
		expect(decodeTaps(t("h", "i", "space", "y", "o", "return"))).toEqual({ text: "hi yo\n", backspaces: 0 });
	});

	it("backspaces within the clip first, then into the transcript", () => {
		expect(decodeTaps(t("a", "b", "backspace", "c"))).toEqual({ text: "ac", backspaces: 0 });
		expect(decodeTaps(t("backspace", "backspace", "x"))).toEqual({ text: "x", backspaces: 2 });
	});

	it("capitalizes only the letter after shift", () => {
		expect(decodeTaps(t("shift", "h", "i"))).toEqual({ text: "Hi", backspaces: 0 });
	});
});

describe("parseReading", () => {
	it("builds the text from the taps, not from anything else the model says", () => {
		const r = parseReading(reply({
			viewpoint: "left side",
			taps: [{ where: "a", keys: ["q", "w"], pick: "w" }, { where: "b", keys: ["e"], pick: "e" }],
			text: "hello",
			confidence: 0.4,
			observation: "two taps",
		}));
		expect(r).toEqual({
			text: "we",
			backspaces: 0,
			confidence: 0.4,
			typing: true,
			observation: "two taps",
			viewpoint: "left side",
			taps: ["q/w→w", "e"],
		});
	});

	it("finds the JSON inside a code fence or prose", () => {
		const r = parseReading('Here:\n```json\n{"taps":[{"keys":["l","k"],"pick":"l"}],"confidence":0.5}\n```');
		expect(r.text).toBe("l");
		expect(r.taps).toEqual(["l/k→l"]);
	});

	it("labels special keys in the tap log", () => {
		expect(parseReading(reply({ taps: [{ keys: ["space", "b"], pick: "space" }, { keys: ["backspace"] }] })).taps)
			.toEqual(["␣/b→␣", "⌫"]);
	});

	it("has zero confidence and no typing when there are no taps", () => {
		expect(parseReading(reply({ taps: [], confidence: 0.9 }))).toMatchObject({ text: "", confidence: 0, typing: false });
	});

	it("clamps confidence into range", () => {
		const tap = [{ keys: ["a"] }];
		expect(parseReading(reply({ taps: tap, confidence: 3 })).confidence).toBe(1);
		expect(parseReading(reply({ taps: tap, confidence: -1 })).confidence).toBe(0);
	});

	it("turns an unparseable reply into an empty reading instead of throwing", () => {
		for (const raw of ["", null, "I can't see the screen.", "{not json}"]) {
			expect(parseReading(raw)).toMatchObject({ text: "", backspaces: 0, confidence: 0, unparsed: true });
		}
	});
});

describe("clipPrompt", () => {
	it("says when nothing has been typed yet", () => {
		expect(clipPrompt("")).toMatch(/first clip/);
	});

	it("passes only the tail of a long transcript", () => {
		const long = "a".repeat(CONTEXT_CHARS) + "TAIL";
		const prompt = clipPrompt(long, 3);
		expect(prompt).toMatch(/about 3 seconds/);
		expect(prompt).toContain("TAIL");
		expect(prompt).not.toContain("a".repeat(CONTEXT_CHARS));
	});
});
