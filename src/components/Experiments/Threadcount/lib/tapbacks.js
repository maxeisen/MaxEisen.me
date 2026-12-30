// Tapbacks, by the last digit of Messages' associated_message_type: 2000 is
// a heart, 3000 a heart taken back, and so on. 6 is any other emoji (kept in
// associated_message_emoji), 7 a sticker.

export const LOVE = 0;
export const HAHA = 3;
const KINDS = [
	{ emoji: "❤️", word: "love" },
	{ emoji: "👍", word: "like" },
	{ emoji: "👎", word: "dislike" },
	{ emoji: "😂", word: "laugh" },
	{ emoji: "‼️", word: "emphasize" },
	{ emoji: "❓", word: "question" },
	{ emoji: "🙂", word: "emoji" },
	{ emoji: "🏷️", word: "sticker" },
];

export const tapEmoji = (t) => t.emoji || KINDS[t.kind].emoji;
/** For Ask's table: a word for the six Messages names, else the emoji. */
export const tapWord = (t) => t.emoji || KINDS[t.kind].word;

/**
 * Tapbacks still standing, given every one sent: each person has at most one
 * on each part of a message, a new one replaces it, and one can be taken back.
 *
 * @param {{ ms: number, type: number, target: string, who: string, [k: string]: any }[]} sent
 *   target: associated_message_guid, "p:0/GUID" or "bp:GUID"
 * @returns {{ guid: string, kind: number }[]}  with everything else in the entry, too
 */
export function standing(sent) {
	const now = new Map(); // target + person → tapback
	for (const t of [...sent].sort((a, b) => a.ms - b.ms)) {
		const kind = t.type % 1000;
		if (!KINDS[kind]) continue;
		const slot = `${t.target}\n${t.who}`;
		if (t.type < 3000) now.set(slot, { ...t, kind, guid: t.target.replace(/^bp:/, "").replace(/^p:\d+\//, "") });
		// Swapping one for another can log the old one's removal last.
		else if (now.get(slot)?.kind === kind) now.delete(slot);
	}
	return [...now.values()];
}

/** For a bubble: [{ emoji, count, who: "You, Maya" }], commonest first. */
export function tally(taps, labelOf) {
	const by = new Map();
	for (const t of taps) {
		const e = tapEmoji(t);
		if (!by.has(e)) by.set(e, []);
		by.get(e).push(t.mine ? "You" : labelOf(t.key));
	}
	return [...by].map(([emoji, names]) => ({ emoji, count: names.length, who: names.join(", ") })).sort((a, b) => b.count - a.count);
}
