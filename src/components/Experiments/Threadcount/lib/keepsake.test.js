import { describe, it, expect, vi } from "vitest";
import { makePdf } from "./pdf.js";
import { keepsakePages } from "./keepsake.js";

describe("makePdf", () => {
	const page = { jpeg: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9), width: 2, height: 3 };
	const pdf = makePdf([page, page], { width: 432, height: 540, title: "You and Zoë" });
	const text = new TextDecoder("latin1").decode(pdf);

	it("points its table at every object", () => {
		const start = Number(text.match(/startxref\n(\d+)/)[1]);
		expect(text.slice(start, start + 4)).toBe("xref");
		const offsets = [...text.slice(start).matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
		expect(offsets).toHaveLength(9);
		offsets.forEach((o, i) => expect(text.slice(o)).toMatch(new RegExp(`^${i + 1} 0 obj\n`)));
	});

	it("has the pages and a title in any alphabet", () => {
		expect(text).toContain("/Count 2");
		expect(text).toContain("<FEFF0059006F007500200061006E00640020005A006F00EB>");
	});
});

describe("keepsakePages", () => {
	const cards = ["first", "today", "total"].map((id) => ({ id, kicker: id, big: "1", line: "x" }));
	const opening = { date: "Jan 1", messages: [{ mine: true, who: null, text: "secret" }] };
	const book = (opts) => keepsakePages({ title: "Us", dates: "", count: "", cards, opening, ...opts });

	it("leaves out the card about today, and the first messages unless words are wanted", () => {
		expect(book({ words: true })).toHaveLength(4); // cover, first, opening, total
		expect(book({ words: false })).toHaveLength(3);
		const dialect = [...cards, { id: "words", kicker: "w", big: "1", line: "x", chips: ["ugly mug ×4"] }];
		expect(book({ cards: dialect, words: true })).toHaveLength(5);
		expect(book({ cards: dialect, words: false })).toHaveLength(3); // it's nothing but words
	});

	it("writes nothing from a message when words are off", () => {
		const ctx = new Proxy({ measureText: (t) => ({ width: t.length }), fillText: vi.fn() }, { get: (t, k) => t[k] ?? (() => {}), set: () => true });
		const quoted = [{ ...cards[0], quote: { mine: true, text: "secret" } }];
		const written = (words) => {
			ctx.fillText.mockClear();
			for (const draw of book({ cards: quoted, words })) draw({ getContext: () => ctx });
			return ctx.fillText.mock.calls.map((c) => c[0]).join(" ");
		};
		expect(written(false)).not.toContain("secret");
		expect(written(true)).toContain("secret");
	});
});
