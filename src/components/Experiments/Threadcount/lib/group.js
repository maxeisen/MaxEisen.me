// A group chat's awards, worked out from its messages and tapbacks. People
// are numbers here: ME, or whatever `who` maps a handle key to, so someone's
// phone and email count as one person. The definitions:
//
//   conversation  as in story.js: it starts after eight hours of quiet. Its
//                 first message is from whoever started it, its last from
//                 whoever killed it. The latest one isn't over, so has no killer.
//   rates         are out of a person's own messages, so they don't just go to
//                 whoever talks most; only people with MIN_FOR_RATE count

import { byMonth, biggestDay, CONVERSATION_GAP_MS } from "./story.js";
import { HAHA, LOVE } from "./tapbacks.js";

export const ME = -1;
const UNKNOWN = -2; // Messages didn't keep who sent it
export const MIN_FOR_RATE = 30;

/** For the picker: groups with the most messages first, and everyone who's in each or ever wrote in it. */
export function groupList(groups) {
	return groups
		.map(({ id, name, chats, members, rows }) => ({ id, name, chats, members: [...new Set([...members, ...rows.map((r) => r.key).filter(Boolean)])], count: rows.length }))
		.sort((a, b) => b.count - a.count);
}

/** A Map of counts → [[person, count]], most first. */
const ranked = (map) => [...map].sort((a, b) => b[1] - a[1]);
const add = (map, k, n = 1) => map.set(k, (map.get(k) || 0) + n);

/**
 * @param {{ members: string[], rows: import("./chatdb.js").WordRow[] }} group
 * @param {Map<string, number>} who  handle key → person
 */
export function buildAwards({ members, rows }, who, { now = Date.now() } = {}) {
	const personOf = (r) => (r.mine ? ME : (who.get(r.key) ?? UNKNOWN));
	const sent = new Map([[ME, 0], ...members.map((k) => [who.get(k) ?? UNKNOWN, 0])]);
	const inGroup = new Set(sent.keys());
	const starts = new Map();
	const kills = new Map();
	const late = new Map();
	const got = { laugh: new Map(), love: new Map() };
	const gave = new Map();
	const pairs = new Map(); // "from>to" → tapbacks
	let taps = 0;
	let hit = null;

	rows.forEach((r, i) => {
		const p = personOf(r);
		add(sent, p);
		if (new Date(r.ms).getHours() < 5) add(late, p);
		if (!i || r.ms - rows[i - 1].ms >= CONVERSATION_GAP_MS) add(starts, p);
		const nextMs = rows[i + 1]?.ms ?? now;
		if (nextMs - r.ms >= CONVERSATION_GAP_MS && i < rows.length - 1) add(kills, p);
		if (!r.taps) return;
		taps += r.taps.length;
		let others = 0;
		for (const t of r.taps) {
			const from = personOf(t);
			if (from === p) continue; // your own doesn't count
			others++;
			if (t.kind === HAHA) add(got.laugh, p);
			if (t.kind === LOVE) add(got.love, p);
			add(gave, from);
			if (from !== UNKNOWN && p !== UNKNOWN) add(pairs, `${from}>${p}`);
		}
		if (others > (hit?.count ?? 0)) hit = { count: others, who: p, ms: r.ms, text: r.text, id: r.id, files: r.files };
	});
	for (const m of [sent, starts, kills, late, got.laugh, got.love, gave]) m.delete(UNKNOWN);

	const rate = (map) =>
		[...map]
			.filter(([p]) => sent.get(p) >= MIN_FOR_RATE)
			.map(([p, n]) => ({ who: p, rate: n / sent.get(p), count: n }))
			.sort((a, b) => b.rate - a.rate);
	const [pair] = ranked(pairs);
	const everyone = ranked(sent);
	const quietest = everyone.filter(([p]) => inGroup.has(p)).pop();
	return {
		total: rows.length,
		people: everyone.length,
		taps,
		first: { ms: rows[0].ms, who: personOf(rows[0]), text: rows[0].text, id: rows[0].id, files: rows[0].files },
		last: rows[rows.length - 1].ms,
		...byMonth(rows),
		biggestDay: biggestDay(rows),
		sent: everyone,
		starts: ranked(starts),
		kills: rate(kills),
		late: rate(late),
		laughs: ranked(got.laugh),
		loves: ranked(got.love),
		gave: ranked(gave),
		fan: pair && { from: Number(pair[0].split(">")[0]), to: Number(pair[0].split(">")[1]), count: pair[1] },
		hit,
		quietest: { who: quietest[0], count: quietest[1] },
	};
}
