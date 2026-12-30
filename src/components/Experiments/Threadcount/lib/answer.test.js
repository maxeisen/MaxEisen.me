import { describe as suite, it, expect } from "vitest";
import { cellText, describe, heading, stampText, toTable } from "./answer.js";

suite("cellText", () => {
	it("reads is_from_me as who sent it", () => {
		expect(cellText(1, "is_from_me")).toBe("You");
		expect(cellText(0, "from_me")).toBe("Them");
		expect(cellText(1, "messages")).toBe("1");
	});

	it("puts commas in big numbers but not years, and trims fractions", () => {
		expect(cellText(153700, "messages")).toBe("153,700");
		expect(cellText(4200, "messages")).toBe("4,200");
		expect(cellText(2025, "year")).toBe("2025");
		expect(cellText(12.3456, "avg")).toBe("12.35");
		expect(cellText(12345678901234567890n, "big")).toBe("12,345,678,901,234,567,890");
	});

	it("shows nothing as a dash, and blobs by size", () => {
		expect(cellText(null)).toBe("—");
		expect(cellText(new Uint8Array(3))).toBe("(3 bytes)");
		expect(cellText("hey")).toBe("hey");
	});

	it("writes dates, hours and numbers people can read", () => {
		expect(stampText("2024-03-05 21:14:00")).toMatch(/^Mar 5, 2024, 9:14\sPM$/);
		expect(stampText("2024-03-05")).toBe("Mar 5, 2024");
		expect(stampText("2024-03 ish")).toBeNull();
		expect(cellText("21", "hour")).toBe("9 pm");
		expect(cellText("+16045550123", "handle")).toBe("(604) 555-0123");
		expect(heading("first_sent")).toBe("First sent");
	});
});

suite("describe", () => {
	it("is empty, one value, or one row of facts", () => {
		expect(describe({ columns: ["n"], rows: [] })).toEqual({ kind: "empty" });
		expect(describe({ columns: ["times_said"], rows: [[1234]] })).toEqual({ kind: "single", text: "1,234", label: "Times said", long: false });
		expect(describe({ columns: ["sent", "received"], rows: [[3, 4]] })).toEqual({ kind: "record", fields: [{ label: "Sent", text: "3" }, { label: "Received", text: "4" }] });
	});

	it("knows messages, whoever sent them, and keeps other columns beside them", () => {
		const d = describe({
			columns: ["id", "sent_at", "is_from_me", "person", "group_name", "text", "length"],
			rows: [[7, "2024-03-05 21:14:00", 1, "+16045550123", null, "a long\nmessage", 14], [8, "2024-03-06 09:00:00", 0, "Sam", "Climbers", null, 0]],
		});
		expect(d.kind).toBe("messages");
		expect(d.messages[0]).toMatchObject({ id: 7, mine: true, who: "(604) 555-0123", group: null, text: "a long\nmessage", extras: [{ label: "Length", text: "14" }] });
		expect(d.messages[1]).toMatchObject({ mine: false, who: "Sam", group: "Climbers", text: null });
	});

	it("falls back from a missing name to the handle", () => {
		const d = describe({ columns: ["contact_name", "handle", "sent_at", "text"], rows: [[null, "sam@example.com", "2024-01-01 00:00:00", "hi"]] });
		expect(d.messages[0]).toMatchObject({ who: "sam@example.com", mine: null, extras: [] });
	});

	it("ranks a label with a count, even when the label is a message", () => {
		const d = describe({ columns: ["text", "times"], rows: [["ok", 90], ["lol", 40]] });
		expect(d).toMatchObject({ kind: "ranking", label: "Text", unit: "Times", rows: [{ label: "ok", value: 90 }, { label: "lol", value: 40 }] });
	});

	it("leaves anything wider as a table", () => {
		const d = describe({ columns: ["person", "sent", "received"], rows: [["Sam", 1, 2], ["Ana", 3, null]] });
		expect(d.kind).toBe("table");
		expect(d.columns.map((c) => c.numeric)).toEqual([false, true, true]);
		expect(toTable({ columns: ["is_from_me", "n"], rows: [[1, 5]] }).rows).toEqual([["You", "5"]]);
	});
});
