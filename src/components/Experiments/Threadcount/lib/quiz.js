// "Who said it?": rounds made from real messages, with one person or a whole
// group. A message qualifies if it says enough to guess from, has no link or
// long number in it (codes, phone numbers), and only one person ever sent it.
//
// People are numbers: ME, and THEM one-on-one, or group.js's in a group.

import { words } from "./story.js";
import { ME } from "./group.js";

export const THEM = 0;
export const ROUNDS = 8;
const MIN_ROUNDS = 4;
const MOST_CHOICES = 4;

function shuffle(list, random) {
	for (let i = list.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[list[i], list[j]] = [list[j], list[i]];
	}
	return list;
}

/**
 * @param {{ id: number, ms: number, text: string | null, who: number }[]} messages
 * @param {{ random: () => number, choices: (who: number, everyone: number[]) => number[] }} opts
 * @returns {{ kind: "who" | "year", id: number, text: string, who: number, ms: number, answer: number, choices: number[] }[]}
 *   empty if there's too little to play with
 */
function makeRounds(messages, { random, choices }) {
	const seen = new Map(); // normalized text → its first message, and whether it's still usable
	const years = new Set();
	for (const m of messages) {
		const year = new Date(m.ms).getFullYear();
		years.add(year);
		if (!m.text || m.text.length > 180 || /https?:|www\.|\d{4,}/i.test(m.text)) continue;
		const list = words(m.text);
		if (list.length < 4) continue;
		const id = list.join(" ");
		const s = seen.get(id);
		if (!s) seen.set(id, { m, year, oneSender: true, oneYear: true });
		else {
			if (s.m.who !== m.who) s.oneSender = false;
			if (s.year !== year) s.oneYear = false;
		}
	}
	const pools = new Map(); // person → their messages
	for (const s of shuffle([...seen.values()].filter((x) => x.oneSender), random)) {
		if (!pools.has(s.m.who)) pools.set(s.m.who, []);
		pools.get(s.m.who).push(s);
	}
	if (pools.size < 2) return [];

	// One from each person in turn, so guessing the chattiest every time
	// scores no better.
	const everyone = shuffle([...pools.keys()], random);
	const picked = [];
	for (let n = 0; picked.length < ROUNDS; n++) {
		const more = everyone.filter((p) => pools.get(p)[n]);
		if (more.length < 2) break; // only one person left: too easy
		for (const p of more) if (picked.length < ROUNDS) picked.push(pools.get(p)[n]);
	}
	if (picked.length < MIN_ROUNDS) return [];

	const allYears = [...years].sort((a, b) => a - b);
	return shuffle(picked, random).map(({ m, year, oneYear }, i) => {
		const round = { id: m.id, text: m.text, who: m.who, ms: m.ms };
		if (i % 3 !== 2 || !oneYear || allYears.length < 3) return { kind: "who", ...round, answer: m.who, choices: choices(m.who, everyone) };
		const near = allYears.filter((y) => y !== year).sort((a, b) => Math.abs(a - year) - Math.abs(b - year) || a - b);
		return { kind: "year", ...round, answer: year, choices: [year, ...near.slice(0, 3)].sort((a, b) => a - b) };
	});
}

/** With one person: rows are everyone's one-on-one messages, keys theirs. */
export function buildQuiz(rows, keys, random = Math.random) {
	const theirs = new Set(keys);
	const messages = rows.filter((r) => theirs.has(r.key)).map((r) => ({ id: r.id, ms: r.ms, text: r.text, who: r.mine ? ME : THEM }));
	return makeRounds(messages, { random, choices: () => [ME, THEM] });
}

/** With a group: rows are its messages, who maps handle keys to people. */
export function buildGroupQuiz(rows, who, random = Math.random) {
	const messages = rows.filter((r) => r.mine || who.has(r.key)).map((r) => ({ id: r.id, ms: r.ms, text: r.text, who: r.mine ? ME : who.get(r.key) }));
	return makeRounds(messages, {
		random,
		choices: (answer, everyone) => shuffle([answer, ...shuffle(everyone.filter((p) => p !== answer), random).slice(0, MOST_CHOICES - 1)], random),
	});
}
