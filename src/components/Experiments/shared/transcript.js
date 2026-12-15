// The transcript an experiment (xrayder, lipray) builds up, one clip's reading at a time.
//
// Kept as segments rather than one string so the page can show how sure the
// model was about each stretch of text. A reading may start with backspaces,
// which eat from the end of earlier segments before its own text is added.

/** @typedef {{ text: string, confidence: number }} Segment */

/**
 * @param {Segment[]} segments
 * @param {{ text?: string, backspaces?: number, confidence?: number }} reading
 * @returns {Segment[]} a new list; the input is not changed
 */
export function applyReading(segments, reading) {
	const next = segments.map((s) => ({ ...s }));

	let remove = Math.max(0, Math.floor(reading?.backspaces || 0));
	while (remove > 0 && next.length) {
		const last = next[next.length - 1];
		const chars = Array.from(last.text);
		if (chars.length <= remove) {
			remove -= chars.length;
			next.pop();
		} else {
			last.text = chars.slice(0, chars.length - remove).join("");
			remove = 0;
		}
	}

	const text = reading?.text || "";
	if (text) next.push({ text, confidence: reading.confidence ?? 0 });
	return next;
}

/** The plain transcript, for the next clip's context and for copying. */
export function transcriptText(segments) {
	return segments.map((s) => s.text).join("");
}

/** "high" | "mid" | "low", for styling a segment by how sure the model was. */
export function confidenceBand(confidence) {
	if (confidence >= 0.7) return "high";
	if (confidence >= 0.4) return "mid";
	return "low";
}
