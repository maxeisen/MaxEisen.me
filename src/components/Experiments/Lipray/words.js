// Turning a lipray reading's words into transcript segments (see
// ../shared/transcript.js), one per word so each word carries its own
// confidence and alternatives.

/** @typedef {{ word: string, alternatives: string[], confidence: number }} Word */

/**
 * Spaces are segments of their own, so a low-confidence word's dotted
 * underline doesn't run under the space before it.
 *
 * @param {string} before  the transcript so far, to know whether a space is needed
 * @param {Word[]} words
 * @returns {{ text: string, confidence: number, title: string }[]}
 */
export function wordSegments(before, words = []) {
	let needsSpace = before.length > 0 && !/\s$/.test(before);
	const out = [];
	for (const w of words) {
		if (needsSpace) out.push({ text: " ", confidence: 1, title: "" });
		needsSpace = true;
		const pct = `${Math.round(w.confidence * 100)}%`;
		const title = w.word === "?"
			? "A word Astra saw but couldn't read"
			: w.alternatives.length
				? `${pct}; could also be: ${w.alternatives.join(", ")}`
				: pct;
		out.push({ text: w.word, confidence: w.confidence, title });
	}
	return out;
}

/** How a word shows in the clip log: "my (by/pie)", or just "name". */
export function wordLabel(w) {
	return w.alternatives.length ? `${w.word} (${w.alternatives.join("/")})` : w.word;
}
