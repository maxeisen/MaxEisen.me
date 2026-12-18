import { describe, it, expect } from "vitest";
import { cellText, isSingleValue } from "./answer.js";

describe("cellText", () => {
	it("reads is_from_me as who sent it", () => {
		expect(cellText(1, "is_from_me")).toBe("You");
		expect(cellText(0, "from_me")).toBe("Them");
		expect(cellText(1, "messages")).toBe("1");
	});

	it("puts commas in big numbers but not years, and trims fractions", () => {
		expect(cellText(153700, "messages")).toBe("153,700");
		expect(cellText(2025, "year")).toBe("2025");
		expect(cellText(12.3456, "avg")).toBe("12.35");
		expect(cellText(12345678901234567890n, "big")).toBe("12,345,678,901,234,567,890");
	});

	it("shows nothing as a dash, and blobs by size", () => {
		expect(cellText(null)).toBe("—");
		expect(cellText(new Uint8Array(3))).toBe("(3 bytes)");
		expect(cellText("hey")).toBe("hey");
	});
});

describe("isSingleValue", () => {
	it("is one row with one column", () => {
		expect(isSingleValue({ columns: ["n"], rows: [[3]] })).toBe(true);
		expect(isSingleValue({ columns: ["n"], rows: [[3], [4]] })).toBe(false);
		expect(isSingleValue({ columns: ["a", "b"], rows: [[3, 4]] })).toBe(false);
	});
});
