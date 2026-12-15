import { describe, it, expect } from "vitest";
import { INSTRUCTIONS, clipPrompt, cleanWords, parseLipReading } from "./lipray.js";

describe("lipray instructions", () => {
	it("say the clip is silent and ask for alternatives per word", () => {
		expect(INSTRUCTIONS).toMatch(/no audio/);
		expect(INSTRUCTIONS).toMatch(/"alternatives"/);
		expect(INSTRUCTIONS).toMatch(/three-quarter/);
	});
});

describe("clipPrompt", () => {
	it("passes the transcript tail as context, quoted", () => {
		const p = clipPrompt("x".repeat(300) + " we went to", 4);
		expect(p).toContain("about 4 seconds");
		expect(p).toContain('we went to"');
		expect(p).not.toContain("x".repeat(201));
	});

	it("says so when nothing has been said yet", () => {
		expect(clipPrompt("")).toMatch(/first clip/);
	});
});

describe("cleanWords", () => {
	it("lowercases, strips punctuation, keeps apostrophes and '?'", () => {
		const words = cleanWords([{ word: "Don't,", confidence: 0.6 }, { word: "?" , confidence: 0.9 }, { word: "Paris." }], 0.3);
		expect(words).toEqual([
			{ word: "don't", alternatives: [], confidence: 0.6 },
			{ word: "?", alternatives: [], confidence: 0 },
			{ word: "paris", alternatives: [], confidence: 0.3 },
		]);
	});

	it("dedupes alternatives, drops the word itself, caps at three", () => {
		const [w] = cleanWords([{ word: "bat", alternatives: ["mat", "Pat", "mat", "bat", "pad", "man"], confidence: 2 }]);
		expect(w).toEqual({ word: "bat", alternatives: ["mat", "pat", "pad"], confidence: 1 });
	});

	it("drops things that aren't words", () => {
		expect(cleanWords([{ word: "" }, { word: "two words" }, { word: 3 }, null, "<>", "!!"])).toEqual([]);
	});
});

describe("parseLipReading", () => {
	it("builds the text from the words", () => {
		const r = parseLipReading('```json\n{"viewpoint":"front","speaking":true,"words":[{"word":"my","alternatives":["by","pie"],"confidence":0.5},{"word":"name","confidence":0.8}],"confidence":0.6,"observation":"clear view"}\n```');
		expect(r).toEqual({
			text: "my name",
			words: [
				{ word: "my", alternatives: ["by", "pie"], confidence: 0.5 },
				{ word: "name", alternatives: [], confidence: 0.8 },
			],
			speaking: true,
			confidence: 0.6,
			observation: "clear view",
			viewpoint: "front",
		});
	});

	it("reports silence with no words and zero confidence", () => {
		const r = parseLipReading('{"viewpoint":"profile","speaking":false,"words":[],"confidence":0.9,"observation":"mouth closed"}');
		expect(r).toMatchObject({ text: "", speaking: false, confidence: 0 });
	});

	it("turns an unreadable reply into an empty reading", () => {
		expect(parseLipReading("sorry, I can't")).toMatchObject({ text: "", unparsed: true, observation: "sorry, I can't" });
		expect(parseLipReading("")).toMatchObject({ text: "", unparsed: true });
		expect(parseLipReading("{nope}")).toMatchObject({ unparsed: true });
	});
});
