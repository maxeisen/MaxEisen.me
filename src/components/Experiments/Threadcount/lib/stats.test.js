import { describe, it, expect } from "vitest";
import { overview, perPerson, overallReply, longestStreak, milestones, summarize, dayNumber, dayDate, DAY_MS } from "./stats.js";

const min = 60_000;
const hour = 60 * min;

/** msgs from [Date, fromMe, handle] rows, sorted. */
function msgs(rows) {
	const sorted = [...rows].sort((a, b) => a[0] - b[0]);
	return {
		date: Float64Array.from(sorted.map((r) => +r[0])),
		fromMe: Uint8Array.from(sorted.map((r) => r[1])),
		handle: Int32Array.from(sorted.map((r) => r[2] ?? -1)),
	};
}

const at = (y, m, d, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi);

describe("dayNumber", () => {
	it("counts local calendar days and round-trips through dayDate", () => {
		expect(dayNumber(at(2024, 3, 1, 23, 59)) - dayNumber(at(2024, 2, 29, 0, 1))).toBe(1);
		expect(dayDate(dayNumber(at(2024, 7, 4, 18))).getDate()).toBe(4);
	});
});

describe("summarize", () => {
	it("gives the mean and median", () => {
		expect(summarize([])).toEqual({ count: 0, mean: null, median: null });
		expect(summarize([1, 9, 2])).toEqual({ count: 3, mean: 4, median: 2 });
		expect(summarize([4, 1, 3, 2]).median).toBe(2.5);
	});
});

describe("overview", () => {
	const now = +at(2026, 12, 17);
	const m = msgs([
		[at(2019, 5, 1), 1],
		[at(2022, 1, 1), 0],
		[at(2026, 3, 3, 9), 1],
		[at(2026, 3, 3, 10), 0],
		[at(2026, 3, 3, 11), 1],
		[at(2026, 12, 16), 0],
	]);
	const o = overview(m, { now });

	it("counts sent and received", () => {
		expect([o.total, o.sent, o.received]).toEqual([6, 3, 3]);
	});

	it("charts the last five calendar years, leaving out older ones", () => {
		expect(o.byYear.map((y) => y.year)).toEqual([2022, 2023, 2024, 2025, 2026]);
		expect(o.byYear.map((y) => y.total)).toEqual([1, 0, 0, 0, 4]);
		expect(o.byYear[4]).toMatchObject({ sent: 2, received: 2 });
	});

	it("averages per calendar day from the first message to the last", () => {
		const days = dayNumber(at(2026, 12, 16)) - dayNumber(at(2019, 5, 1)) + 1;
		expect(o.days).toBe(days);
		expect(o.perDay).toBeCloseTo(6 / days);
		expect(o.pastYear).toBe(4);
		expect(o.activeDays).toBe(4);
	});

	it("finds the busiest day", () => {
		expect(o.busiest.count).toBe(3);
		expect(o.busiest.date.getMonth()).toBe(2);
	});

	it("handles no messages", () => {
		const empty = overview(msgs([]), { now });
		expect(empty).toMatchObject({ total: 0, perDay: 0, first: null, busiest: null });
	});
});

describe("perPerson", () => {
	// Person 0: four days in a row where both of you texted, a gap, then two.
	// On 3/5 only you texted, which breaks nothing but doesn't count either.
	const rows = [];
	for (const d of [1, 2, 3, 4]) rows.push([at(2025, 3, d, 9), 0, 0], [at(2025, 3, d, 9, 10), 1, 0]);
	rows.push([at(2025, 3, 5, 9), 1, 0]);
	rows.push([at(2025, 3, 10, 9), 1, 0], [at(2025, 3, 10, 10), 0, 0], [at(2025, 3, 11, 9), 0, 0], [at(2025, 3, 11, 9, 30), 1, 0]);
	// Person 1 (two handles merged): one reply after two days, which isn't a reply.
	rows.push([at(2025, 4, 1), 0, 1], [at(2025, 4, 3), 1, 2]);
	// A group message: no person.
	rows.push([at(2025, 4, 2), 0, -1]);
	const m = msgs(rows);
	const people = perPerson(m, Int32Array.of(0, 1, 1), 2);

	it("counts each person's messages, merging their handles", () => {
		expect(people.map((p) => p.count)).toEqual([13, 2]);
		expect(people[0]).toMatchObject({ sent: 7, received: 6 });
		expect(people[1]).toMatchObject({ sent: 1, received: 1 });
	});

	it("finds the longest run of days you both texted", () => {
		expect(people[0].streak.days).toBe(4);
		expect(people[0].streak.start.getDate()).toBe(1);
		expect(people[0].streak.end.getDate()).toBe(4);
		expect(people[1].streak.days).toBe(0);
		expect(longestStreak(people).index).toBe(0);
	});

	it("times replies each way, ignoring gaps over a day", () => {
		// Yours: 10 min ×4, 30 min. (3/10 9:00 → 3/10 10:00 is theirs, 1 h.)
		expect(people[0].myReply.count).toBe(5);
		expect(people[0].myReply.median).toBe(10 * min);
		expect(people[0].myReply.mean).toBe((4 * 10 + 30) * min / 5);
		// Theirs: 9:10 one day → 9:00 the next is 23 h 50 min, just inside a
		// day, three times; and 1 h on 3/10.
		expect(people[0].theirReply.count).toBe(4);
		expect(people[0].theirReply.median).toBe(23 * hour + 50 * min);
		expect(people[1].myReply.count).toBe(0);
		expect(overallReply(people).count).toBe(5);
	});
});

describe("milestones", () => {
	const now = +at(2026, 12, 17);
	it("dates the ones passed and projects the next two at the given pace", () => {
		const n = 12_000;
		const start = +at(2020, 1, 1);
		const m = { date: Float64Array.from({ length: n }, (_, i) => start + i * hour) };
		const ms = milestones(m, { now, perDay: 100 });
		expect(ms.map((x) => x.goal)).toEqual([1_000, 5_000, 10_000, 25_000, 50_000]);
		expect(ms[2]).toMatchObject({ reached: true });
		expect(+ms[2].date).toBe(start + 9_999 * hour);
		expect(ms[3]).toMatchObject({ reached: false, remaining: 13_000 });
		expect(ms[3].progress).toBeCloseTo(12 / 25);
		expect(+ms[3].eta).toBe(now + 130 * DAY_MS);
	});

	it("leaves the date off when there's no recent pace", () => {
		const ms = milestones({ date: new Float64Array(10) }, { now, perDay: 0 });
		expect(ms[0]).toMatchObject({ goal: 1_000, eta: null });
	});
});
