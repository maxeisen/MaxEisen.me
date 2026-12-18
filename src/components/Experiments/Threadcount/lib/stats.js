// Everything threadcount shows, worked out from readMessages()'s arrays.
// Pure functions of their inputs (plus `now`), so the page can recompute
// when names arrive and tests can pin the definitions down:
//
//   streak      consecutive calendar days (your local time) on which you and
//               the other person each sent at least one message, 1:1 only
//   reply time  from their last message to your next one (or the other way
//               round) in a 1:1 conversation, counted only when it comes
//               within REPLY_WINDOW_MS: a gap longer than that is a new
//               conversation, not a slow reply
//   per day     messages divided by calendar days, first message to last

export const DAY_MS = 86_400_000;
export const REPLY_WINDOW_MS = DAY_MS;
export const MILESTONES = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];

/** A day number in local time: consecutive calendar days differ by one. */
export function dayNumber(ms) {
	const d = new Date(ms);
	return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

/** Local midnight of a day number, as a Date. */
export function dayDate(day) {
	const u = new Date(day * DAY_MS);
	return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
}

/** { count, mean, median } of a list of durations in ms. */
export function summarize(gaps) {
	if (!gaps.length) return { count: 0, mean: null, median: null };
	const sorted = Float64Array.from(gaps).sort();
	const mid = sorted.length >> 1;
	const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
	let sum = 0;
	for (const g of sorted) sum += g;
	return { count: sorted.length, mean: sum / sorted.length, median };
}

/**
 * Totals, the year chart, daily averages and the busiest day.
 *
 * @param {{ date: Float64Array, fromMe: Uint8Array }} msgs  oldest first
 * @param {{ now?: number, years?: number }} [opts]
 */
export function overview(msgs, { now = Date.now(), years = 5 } = {}) {
	const n = msgs.date.length;
	let sent = 0;
	for (let i = 0; i < n; i++) sent += msgs.fromMe[i];

	const thisYear = new Date(now).getFullYear();
	const byYear = [];
	for (let y = thisYear - years + 1; y <= thisYear; y++) byYear.push({ year: y, sent: 0, received: 0, total: 0 });

	const yearAgo = now - 365 * DAY_MS;
	let pastYear = 0;
	const perDay = new Map();
	for (let i = 0; i < n; i++) {
		const t = msgs.date[i];
		const slot = byYear[new Date(t).getFullYear() - (thisYear - years + 1)];
		if (slot) {
			slot.total++;
			if (msgs.fromMe[i]) slot.sent++;
			else slot.received++;
		}
		if (t > yearAgo && t <= now) pastYear++;
		const d = dayNumber(t);
		perDay.set(d, (perDay.get(d) || 0) + 1);
	}

	let busiest = null;
	for (const [day, count] of perDay) if (!busiest || count > busiest.count) busiest = { day, count };

	const first = n ? msgs.date[0] : null;
	const last = n ? msgs.date[n - 1] : null;
	const days = n ? dayNumber(last) - dayNumber(first) + 1 : 0;
	return {
		total: n,
		sent,
		received: n - sent,
		first,
		last,
		days,
		activeDays: perDay.size,
		perDay: days ? n / days : 0,
		pastYear,
		perDayPastYear: pastYear / 365,
		byYear,
		busiest: busiest && { date: dayDate(busiest.day), count: busiest.count },
	};
}

/**
 * Per-person counts, streaks and reply times for 1:1 conversations.
 *
 * @param {{ date: Float64Array, fromMe: Uint8Array, handle: Int32Array }} msgs
 * @param {Int32Array} personOf  handle index → person index (groupPeople())
 * @param {number} peopleCount
 */
export function perPerson(msgs, personOf, peopleCount) {
	const people = Array.from({ length: peopleCount }, () => ({
		count: 0,
		sent: 0,
		received: 0,
		first: null,
		last: null,
		streak: { days: 0, start: null, end: null },
		myGaps: [],
		theirGaps: [],
		// working state
		lastT: null,
		lastMine: null,
		day: null,
		bits: 0,
		runDay: null,
		runStart: null,
		runLen: 0,
	}));

	// Close out a person's current day: extend or restart their streak.
	const closeDay = (p) => {
		if (p.day === null || p.bits !== 3) return;
		if (p.runDay !== null && p.day === p.runDay + 1) p.runLen++;
		else {
			p.runLen = 1;
			p.runStart = p.day;
		}
		p.runDay = p.day;
		if (p.runLen > p.streak.days) p.streak = { days: p.runLen, start: p.runStart, end: p.day };
	};

	const n = msgs.date.length;
	for (let i = 0; i < n; i++) {
		const h = msgs.handle[i];
		if (h < 0) continue;
		const p = people[personOf[h]];
		const t = msgs.date[i];
		const mine = msgs.fromMe[i] === 1;

		p.count++;
		if (mine) p.sent++;
		else p.received++;
		if (p.first === null) p.first = t;
		p.last = t;

		if (p.lastT !== null && p.lastMine !== mine && t - p.lastT <= REPLY_WINDOW_MS) {
			(mine ? p.myGaps : p.theirGaps).push(t - p.lastT);
		}
		p.lastT = t;
		p.lastMine = mine;

		const d = dayNumber(t);
		if (d !== p.day) {
			closeDay(p);
			p.day = d;
			p.bits = 0;
		}
		p.bits |= mine ? 1 : 2;
	}

	return people.map((p) => {
		closeDay(p);
		const { streak } = p;
		return {
			count: p.count,
			sent: p.sent,
			received: p.received,
			first: p.first,
			last: p.last,
			streak: {
				days: streak.days,
				start: streak.start === null ? null : dayDate(streak.start),
				end: streak.end === null ? null : dayDate(streak.end),
			},
			myReply: summarize(p.myGaps),
			theirReply: summarize(p.theirGaps),
			myGaps: p.myGaps,
		};
	});
}

/** Your reply time across every 1:1 conversation. */
export function overallReply(people) {
	const all = [];
	for (const p of people) for (const g of p.myGaps) all.push(g);
	return summarize(all);
}

/** The person with the longest streak (most recent wins a tie), or null. */
export function longestStreak(people) {
	let best = null;
	people.forEach((p, i) => {
		if (!p.streak.days) return;
		if (!best || p.streak.days > best.streak.days || (p.streak.days === best.streak.days && p.streak.end > best.streak.end)) {
			best = { index: i, streak: p.streak };
		}
	});
	return best;
}

/**
 * Milestones: the ones passed, with the date of the message that passed each,
 * and every one up to and including the second not yet reached, with how far
 * along it is and, at the past year's pace, when it'll land.
 */
export function milestones(msgs, { now = Date.now(), perDay = null } = {}) {
	const total = msgs.date.length;
	const out = [];
	let ahead = 0;
	for (const goal of MILESTONES) {
		if (goal <= total) {
			out.push({ goal, reached: true, date: new Date(msgs.date[goal - 1]), progress: 1 });
			continue;
		}
		const remaining = goal - total;
		const eta = perDay > 0 ? new Date(now + (remaining / perDay) * DAY_MS) : null;
		out.push({ goal, reached: false, remaining, progress: total / goal, eta });
		if (++ahead === 2) break;
	}
	return out;
}
