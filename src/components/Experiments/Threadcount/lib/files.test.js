import { describe, it, expect } from "vitest";
import { bytesOf, isUnreadable } from "./files.js";

describe("bytesOf", () => {
	it("reads a File, and passes kept bytes and nothing through", async () => {
		const kept = new Uint8Array([1, 2, 3]);
		expect(await bytesOf(kept)).toBe(kept);
		expect(await bytesOf(null)).toBeNull();
		expect(await bytesOf(new File([kept], "chat.db"))).toEqual(kept);
	});
});

it("knows a file it can't read from any other failure", () => {
	expect(isUnreadable(new DOMException("gone", "NotReadableError"))).toBe(true);
	expect(isUnreadable(new RangeError("too big"))).toBe(false);
});
