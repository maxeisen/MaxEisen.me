import { describe, it, expect } from "vitest";
import { decodeAttributedBody, messageText } from "./messageText.js";
import { attributedBody } from "./testDb.js";

describe("decodeAttributedBody", () => {
	it("reads the string at each length encoding", () => {
		expect(decodeAttributedBody(attributedBody("Hello"))).toBe("Hello");
		const medium = "love ".repeat(60).trim(); // 299 bytes: a 2-byte length
		expect(decodeAttributedBody(attributedBody(medium))).toBe(medium);
		const long = "x".repeat(70_000); // a 4-byte length
		expect(decodeAttributedBody(attributedBody(long))).toBe(long);
		expect(decodeAttributedBody(attributedBody("café 💬"))).toBe("café 💬");
	});

	it("gives up on anything else", () => {
		expect(decodeAttributedBody(null)).toBeNull();
		expect(decodeAttributedBody(new Uint8Array(40))).toBeNull();
		const cut = attributedBody("Hello there").subarray(0, -32); // into the string itself
		expect(decodeAttributedBody(cut)).toBeNull();
	});
});

describe("messageText", () => {
	it("prefers the text column, falls back to attributedBody, and drops attachment marks", () => {
		expect(messageText("plain", attributedBody("archived"))).toBe("plain");
		expect(messageText(null, attributedBody("archived"))).toBe("archived");
		expect(messageText("", attributedBody("archived"))).toBe("archived");
		expect(messageText("￼", null)).toBeNull();
		expect(messageText("look ￼", null)).toBe("look");
		expect(messageText(null, null)).toBeNull();
	});
});
