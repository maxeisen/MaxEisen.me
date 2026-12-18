import { describe, it, expect } from "vitest";
import { parseVcards, groupPeople } from "./vcard.js";
import { handleKey, displayHandle } from "./handles.js";

describe("handleKey", () => {
	it("makes spellings of one number meet", () => {
		const keys = ["+1 (416) 555-0100", "14165550100", "416-555-0100"].map(handleKey);
		expect(new Set(keys).size).toBe(1);
		expect(handleKey("+44 7911 123456")).toBe(handleKey("07911 123456"));
		expect(handleKey("Ben@Example.com")).toBe("ben@example.com");
		expect(handleKey("12345")).toBe("12345");
		expect(handleKey("")).toBe("");
	});

	it("formats North American numbers for display", () => {
		expect(displayHandle("+14165550100")).toBe("(416) 555-0100");
		expect(displayHandle("+447911123456")).toBe("+447911123456");
		expect(displayHandle("ben@example.com")).toBe("ben@example.com");
	});
});

const VCF = `BEGIN:VCARD\r
VERSION:3.0\r
N:Lee;Ana;;;\r
FN:Ana Lee\r
item1.TEL;type=CELL;type=pref:+1 (416) 555-0100\r
EMAIL;type=INTERNET:ana@example.com\r
PHOTO;ENCODING=b;TYPE=JPEG:AAAA\r
 BBBB\r
END:VCARD\r
BEGIN:VCARD\r
VERSION:3.0\r
N:;;;;\r
ORG:Joe's Pizza\\, Inc.;\r
TEL:416-555-0123\r
END:VCARD\r
BEGIN:VCARD\r
VERSION:3.0\r
FN:No Numbers\r
END:VCARD\r
`;

describe("parseVcards", () => {
	it("reads names (falling back to the company) and handles, skipping cards with none", () => {
		expect(parseVcards(VCF)).toEqual([
			{ name: "Ana Lee", keys: ["4165550100", "ana@example.com"] },
			{ name: "Joe's Pizza, Inc.", keys: ["4165550123"] },
		]);
	});
});

describe("groupPeople", () => {
	it("merges handles on one card into one named person", () => {
		const handles = [
			{ key: "4165550100", ids: ["+14165550100"] },
			{ key: "9995550000", ids: ["+19995550000"] },
			{ key: "ana@example.com", ids: ["ana@example.com"] },
		];
		const { personOf, people } = groupPeople(handles, parseVcards(VCF));
		expect([...personOf]).toEqual([0, 1, 0]);
		expect(people).toEqual([
			{ name: "Ana Lee", handles: ["+14165550100", "ana@example.com"], named: true },
			{ name: "+19995550000", handles: ["+19995550000"], named: false },
		]);
	});
});
