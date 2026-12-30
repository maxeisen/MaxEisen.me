// "Who said it?": rounds made from your real messages with one person. A
// message qualifies if it says enough to guess from, has no link or long
// number in it (codes, phone numbers), and only one of you ever sent it.

import { words } from "./story.js";

export const ROUNDS = 8;
const MIN_ROUNDS = 4;

/**
 * @param {{ ms: number, mine: boolean, key: string, text: string | null }[]} rows
 * @param {string[]} keys
 * @param {() => number} [random]
 * @returns {({ kind: "who", text: string, mine: boolean, ms: number } |
 *   { kind: "year", text: string, mine: boolean, ms: number, year: number, choices: number[] })[]}
 *   empty if there's too little to play with
 */
export function buildQuiz(rows, keys, random = Math.random) {
	const theirs = new Set(keys);
	const seen = new Map(); // normalized text → its first message, and whether it's still usable
	const years = new Set();
	for (const m of rows) {
		if (!theirs.has(m.key)) continue;
		const year = new Date(m.ms).getFullYear();
		years.add(year);
		if (!m.text || m.text.length > 180 || /https?:|www\.|\d{4,}/i.test(m.text)) continue;
		const list = words(m.text);
		if (list.length < 4) continue;
		const id = list.join(" ");
		const s = seen.get(id);
		if (!s) seen.set(id, { m, year, oneSender: true, oneYear: true });
		else {
			if (s.m.mine !== m.mine) s.oneSender = false;
			if (s.year !== year) s.oneYear = false;
		}
	}
	const shuffle = (list) => {
		for (let i = list.length - 1; i > 0; i--) {
			const j = Math.floor(random() * (i + 1));
			[list[i], list[j]] = [list[j], list[i]];
		}
		return list;
	};
	const pool = shuffle([...seen.values()].filter((s) => s.oneSender));
	const mine = pool.filter((s) => s.m.mine);
	const other = pool.filter((s) => !s.m.mine);
	if (Math.min(mine.length, other.length) < MIN_ROUNDS / 2) return [];

	// Half from each of you, so always guessing one side scores no better.
	const picked = shuffle([...mine.slice(0, ROUNDS / 2), ...other.slice(0, ROUNDS / 2)]);
	const allYears = [...years].sort((a, b) => a - b);
	return picked.map(({ m, year, oneYear }, i) => {
		const round = { text: m.text, mine: m.mine, ms: m.ms };
		if (i % 3 !== 2 || !oneYear || allYears.length < 3) return { kind: "who", ...round };
		const near = allYears.filter((y) => y !== year).sort((a, b) => Math.abs(a - year) - Math.abs(b - year) || a - b);
		return { kind: "year", ...round, year, choices: [year, ...near.slice(0, 3)].sort((a, b) => a - b) };
	});
}
