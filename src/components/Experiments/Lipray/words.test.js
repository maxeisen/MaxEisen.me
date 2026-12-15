import { describe, it, expect } from "vitest";
import { wordSegments, wordLabel } from "./words.js";

const w = (word, confidence = 0.5, alternatives = []) => ({ word, confidence, alternatives });

describe("wordSegments", () => {
	it("spaces words apart, and from the transcript before them", () => {
		expect(wordSegments("", [w("my"), w("name")]).map((s) => s.text)).toEqual(["my", " ", "name"]);
		expect(wordSegments("hello", [w("there")]).map((s) => s.text)).toEqual([" ", "there"]);
		expect(wordSegments("hello ", [w("there")]).map((s) => s.text)).toEqual(["there"]);
	});

	it("keeps spaces unshaded, so a guess's underline stops at the word", () => {
		const [space] = wordSegments("hi", [w("x", 0.1)]);
		expect(space).toEqual({ text: " ", confidence: 1, title: "" });
	});

	it("carries each word's confidence and alternatives", () => {
		const [seg] = wordSegments("", [w("bat", 0.4, ["mat", "pat"])]);
		expect(seg).toEqual({ text: "bat", confidence: 0.4, title: "40%; could also be: mat, pat" });
	});

	it("explains an unreadable word", () => {
		expect(wordSegments("", [w("?", 0)])[0].title).toMatch(/couldn't read/);
	});

	it("handles no words", () => {
		expect(wordSegments("x", [])).toEqual([]);
		expect(wordSegments("x")).toEqual([]);
	});
});

describe("wordLabel", () => {
	it("shows alternatives only when there are some", () => {
		expect(wordLabel(w("my", 0.5, ["by", "pie"]))).toBe("my (by/pie)");
		expect(wordLabel(w("name"))).toBe("name");
	});
});
