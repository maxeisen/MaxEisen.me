// The story of you and one person, worked out from the words and times of
// your one-on-one messages. Pure, like stats.js. The definitions:
//
//   conversation  starts with a message sent after CONVERSATION_GAP_MS of
//                 quiet; whoever sent it started it
//   silence       the longest gap between two consecutive messages; whoever
//                 sent the second one broke it
//   laugh         a Haha tapback, or "haha", "lol", 😂 and the like within an
//                 hour of a message from the other person, who gets the credit
//   in a row      messages from one of you with none from the other between
//                 them, all in one conversation
//   your words    words and short phrases you've both used, at a rate at
//                 least DISTINCT_RATIO times that of your other one-on-one
//                 chats. With too little else to compare to, there are none.

import { DAY_MS, perPerson } from "./stats.js";
import { HAHA } from "./tapbacks.js";

const HOUR_MS = 3_600_000;
export const CONVERSATION_GAP_MS = 8 * HOUR_MS;
export const DISTINCT_RATIO = 5;
const MIN_USES = 4; // by the two of you together
const MIN_OTHER_WORDS = 500;
const MAX_PHRASE = 3;

/** Lowercased words of a message, links left out. */
export function words(text) {
	const clean = String(text ?? "").toLowerCase().replace(/(?:https?:\/\/|www\.)\S+/g, " ").replace(/’/g, "'");
	return clean.match(/[\p{L}\p{N}]+(?:'\p{L}+)*/gu) ?? [];
}

/** Calls fn(phrase) for every run of one to three words. */
function eachPhrase(list, fn) {
	for (let i = 0; i < list.length; i++) {
		let phrase = "";
		for (let n = 0; n < MAX_PHRASE && i + n < list.length; n++) {
			phrase = n ? `${phrase} ${list[i + n]}` : list[i];
			fn(phrase);
		}
	}
}

/** The words and phrases that are the two of you's, most telling first. */
export function yourWords(ours, others, limit = 6) {
	const uses = new Map(); // phrase → [theirs, mine]
	let ourTotal = 0;
	for (const m of ours) {
		if (!m.text) continue;
		const list = words(m.text);
		ourTotal += list.length;
		eachPhrase(list, (p) => {
			let u = uses.get(p);
			if (!u) uses.set(p, (u = [0, 0]));
			u[m.mine ? 1 : 0]++;
		});
	}
	const candidates = new Map();
	for (const [phrase, [theirs, mine]] of uses) {
		if (!theirs || !mine || theirs + mine < MIN_USES) continue;
		if (!/\p{L}{4}/u.test(phrase)) continue; // numbers, "ok", "how is"
		candidates.set(phrase, { phrase, count: theirs + mine, elsewhere: 0 });
	}
	if (!candidates.size) return [];
	// How often others say the words a phrase starts and ends with.
	const edges = new Map();
	const edgesOf = (phrase) => {
		const list = phrase.split(" ");
		return [list[0], list[list.length - 1]];
	};
	for (const phrase of candidates.keys()) for (const w of edgesOf(phrase)) edges.set(w, 0);

	let otherTotal = 0;
	for (const m of others) {
		if (!m.text) continue;
		const list = words(m.text);
		otherTotal += list.length;
		for (const w of list) if (edges.has(w)) edges.set(w, edges.get(w) + 1);
		eachPhrase(list, (p) => {
			const c = candidates.get(p);
			if (c) c.elsewhere++;
		});
	}
	if (otherTotal < MIN_OTHER_WORDS) return [];

	// "emergency at" is "emergency" with filler on the end: both ends must be
	// words you two lean towards.
	const leansOurs = (w) => {
		const [a, b] = uses.get(w);
		return (a + b) / ourTotal >= (2 * edges.get(w)) / otherTotal;
	};
	const scored = [];
	for (const c of candidates.values()) {
		const ratio = c.count / ourTotal / ((c.elsewhere + 0.5) / otherTotal);
		if (ratio >= DISTINCT_RATIO && edgesOf(c.phrase).every(leansOurs)) scored.push({ ...c, score: c.count * Math.log(ratio) * (c.phrase.includes(" ") ? 1.5 : 1) });
	}
	scored.sort((a, b) => b.score - a.score || (a.phrase < b.phrase ? -1 : 1));

	// "soup", "soup emergency" and "emergency" are one joke: keep the best.
	const kept = [];
	for (const c of scored) {
		const mine = new Set(c.phrase.split(" "));
		if (kept.some((k) => k.phrase.split(" ").some((w) => w.length > 2 && mine.has(w)))) continue;
		kept.push({ phrase: c.phrase, count: c.count });
		if (kept.length === limit) break;
	}
	return kept;
}

const EMOJI = /\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/gu;

export function topEmoji(messages, limit = 3) {
	const counts = new Map();
	for (const m of messages) for (const e of m.text?.match(EMOJI) ?? []) counts.set(e, (counts.get(e) || 0) + 1);
	return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([emoji, count]) => ({ emoji, count }));
}

const LAUGH = /(?<!\p{L})(?:a?(?:ha){2,}h?|(?:he){2,}|lo+l|lmf?ao+|rofl)(?!\p{L})|[😂🤣]/iu;
export const isLaugh = (text) => !!text && LAUGH.test(text);

// "love you", but not "would love you to come".
const LOVE = /(?<!(?:would|'d|to) )(?<!\p{L})(?:love (?:you|u|ya)|ily|ilysm)(?!\p{L})(?! (?:to|for|if)(?!\p{L}))/u;
export const isLove = (text) => !!text && LOVE.test(words(text).join(" "));

/** Messages per month, first to last, and the busiest one. rows: oldest first, at least one. */
export function byMonth(rows) {
	const monthIndex = (ms) => {
		const d = new Date(ms);
		return d.getFullYear() * 12 + d.getMonth();
	};
	const month0 = monthIndex(rows[0].ms);
	const months = new Array(monthIndex(rows[rows.length - 1].ms) - month0 + 1).fill(0);
	for (const r of rows) months[monthIndex(r.ms) - month0]++;
	const index = months.reduce((best, n, i) => (n > months[best] ? i : best), 0);
	return { months, busiest: { index, count: months[index], date: new Date(Math.floor((month0 + index) / 12), (month0 + index) % 12, 1) } };
}

/** The day with the most messages: { ms: its midnight, count, id: its first message's }. */
export function biggestDay(rows) {
	const days = new Map();
	const firstIds = new Map();
	for (const r of rows) {
		const d = new Date(r.ms);
		const day = +new Date(d.getFullYear(), d.getMonth(), d.getDate());
		if (!days.has(day)) firstIds.set(day, r.id);
		days.set(day, (days.get(day) || 0) + 1);
	}
	const [ms, count] = [...days].reduce((best, d) => (d[1] > best[1] ? d : best));
	return { ms, count, id: firstIds.get(ms) };
}

/**
 * @param {{ id?: number, ms: number, mine: boolean, key: string, text: string | null, taps?: object[] }[]} rows  oldest first
 * @param {string[]} keys  the person's handle keys
 * @param {{ now?: number }} [opts]
 * @returns the story, with the id of any message it points to, or null if there are no messages with them
 */
export function buildStory(rows, keys, { now = Date.now() } = {}) {
	const theirs = new Set(keys);
	const ours = [];
	const others = [];
	for (const r of rows) (theirs.has(r.key) ? ours : others).push(r);
	if (!ours.length) return null;

	const first = ours[0];
	const last = ours[ours.length - 1];
	const hours = new Array(24).fill(0);
	const today = new Date(now);
	const starts = { mine: 0, theirs: 0 };
	const sameDay = new Map(); // year → { count, sample }
	let sent = 0;
	let silence = null;
	const laughs = { mine: 0, theirs: 0 }; // laughs each of you got
	const love = { first: null, count: 0 };
	const years = new Map(); // year → count
	let run = 0;
	let runId; // the message the run began with
	let inARow = { count: 0, mine: false, ms: 0 };

	ours.forEach((m, i) => {
		const d = new Date(m.ms);
		if (m.mine) sent++;
		hours[d.getHours()]++;
		const gap = i ? m.ms - ours[i - 1].ms : Infinity;
		const prev = ours[i - 1];
		if (prev && prev.mine !== m.mine && gap <= HOUR_MS && isLaugh(m.text)) laughs[prev.mine ? "mine" : "theirs"]++;
		for (const t of m.taps ?? []) if (t.kind === HAHA && t.mine !== m.mine) laughs[m.mine ? "mine" : "theirs"]++;
		if (isLove(m.text)) {
			love.first ??= { ms: m.ms, mine: m.mine, id: m.id };
			love.count++;
		}
		run = prev && prev.mine === m.mine && gap < CONVERSATION_GAP_MS ? run + 1 : 1;
		if (run === 1) runId = m.id;
		if (run > inARow.count) inARow = { count: run, mine: m.mine, ms: m.ms, id: runId };
		years.set(d.getFullYear(), (years.get(d.getFullYear()) || 0) + 1);
		if (gap >= CONVERSATION_GAP_MS) starts[m.mine ? "mine" : "theirs"]++;
		if (i && (!silence || gap > silence.ms)) silence = { ms: gap, start: ours[i - 1].ms, end: m.ms, brokenByMe: m.mine, id: m.id };
		if (d.getMonth() === today.getMonth() && d.getDate() === today.getDate() && d.getFullYear() < today.getFullYear()) {
			const y = sameDay.get(d.getFullYear()) ?? { year: d.getFullYear(), count: 0, sample: null, id: m.id };
			y.count++;
			if (!y.sample && m.text) {
				y.sample = { mine: m.mine, text: m.text };
				y.id = m.id;
			}
			sameDay.set(y.year, y);
		}
	});

	const peakHour = hours.reduce((best, n, i) => (n > hours[best] ? i : best), 0);
	const [person] = perPerson(
		{
			date: Float64Array.from(ours, (m) => m.ms),
			fromMe: Uint8Array.from(ours, (m) => (m.mine ? 1 : 0)),
			handle: new Int32Array(ours.length),
		},
		Int32Array.of(0),
		1,
	);

	return {
		total: ours.length,
		sent,
		received: ours.length - sent,
		first: { ms: first.ms, mine: first.mine, text: first.text, id: first.id, files: first.files },
		last: last.ms,
		...byMonth(ours),
		silence: silence && { ...silence, days: Math.floor(silence.ms / DAY_MS) },
		starts,
		hours,
		peakHour,
		lateNight: hours.slice(0, 5).reduce((a, b) => a + b, 0),
		streak: { ...person.streak, id: person.streak.days ? ours.find((m) => m.ms >= +person.streak.start)?.id : undefined },
		reply: { mine: person.myReply, theirs: person.theirReply },
		laughs,
		love,
		inARow,
		biggestDay: biggestDay(ours),
		years: [...years].map(([year, count]) => ({ year, count })),
		words: yourWords(ours, others),
		emoji: topEmoji(ours),
		onThisDay: [...sameDay.values()].sort((a, b) => b.year - a.year)[0] ?? null,
	};
}

