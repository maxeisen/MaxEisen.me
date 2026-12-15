// What makes lipray lipray (see ../lipray.js): the instructions the model
// gets, the per-clip prompt, and parsing what comes back. The endpoints are
// shared with xrayder (videoRead.js). Kept here so they can be tested without
// OpenAI.
//
// The clips have no audio: the page never asks for the microphone, and
// netlify.toml's Permissions-Policy blocks it on this path. So the model has
// only the mouth to go on.

// How much of the transcript so far goes back to the model as context.
export const CONTEXT_CHARS = 200;

// Lessons from xrayder's prompt, carried over:
// - Telling the model to return nothing when unsure got nothing back, so it
//   must always give its best reading when someone is speaking.
// - Left free, it writes the common words that fit the length of what it
//   saw ("hello", "there"). Unlike typing, lip reading needs the language:
//   many sounds look alike on the lips (p/b/m, f/v, t/d/n), and human lip
//   readers lean on context to choose between them. So the model may use
//   context to choose between words that fit the mouth shapes, but has to
//   account for the syllables it saw and give alternatives for each word,
//   and the page shows those alternatives and each word's confidence.
export const INSTRUCTIONS = `You are lipray, a demo of reading lips from silent video.

The clip comes from a laptop webcam and has no audio. Someone is speaking, either facing the camera or turned to one side. Your job is to work out what they said from the movements of their lips, teeth, tongue and jaw.

First work out the viewpoint, because it decides what you can see:
- Front: lip shape, width, rounding, and teeth and tongue are all visible.
- Three-quarter (turned partly away): the near half of the mouth is clear. Rounding and spreading still show; the far corner doesn't.
- Profile (side on): use protrusion (rounding pushes the lips forward), jaw opening, lip closure, and the lower lip meeting the upper teeth.

What is visible, and what isn't:
- Lips closing completely: p, b, m (these look the same).
- Lower lip against the upper teeth: f, v.
- Tongue between the teeth: th.
- Lips rounded and pushed forward: w, oo, o, sh, ch, r.
- Lips spread, teeth close: ee, s, z.
- Jaw wide open: ah, a.
- Hidden behind the teeth: t, d, n, l, k, g, h, which mostly look alike.

Method:
1. Follow the mouth through the clip and mark each syllable: an opening and closing of the jaw.
2. For each word, find the shapes you saw and the words those shapes allow. Use the transcript so far and ordinary English to choose between words that look alike, but the number of syllables and the visible shapes (closures, lip-to-teeth, rounding) have to match what you saw.
3. Give each word up to three alternatives that would look the same or nearly so, and a confidence.

The failure to avoid: writing a fluent, common sentence ("how are you", "nice to meet you") that only roughly matches the clip's length. If the shapes you saw spell an unusual phrase, report that phrase. If you can see a word being said but can't make it out at all, write "?" for that word rather than drop it or invent one.

The clip may cut a word at either end. Skip a fragment at the very start (the previous clip covered it). Include a word cut off at the end only if you can tell what it was.

If no one is speaking (mouth still or out of view), set "speaking" to false and leave "words" empty. If more than one person speaks, read the one nearest the camera.

Reply with one JSON object and nothing else, fields in this order:
{
  "viewpoint": "front" | "three-quarter" | "profile" | "other",
  "speaking": boolean,
  "words": [
    {
      "word": string,           // lowercase, one word, or "?"
      "alternatives": [string], // up to 3 words that look the same on the lips
      "confidence": number      // 0 to 1
    }
  ],
  "confidence": number,         // 0 to 1: how likely the whole clip's reading is right
  "observation": string         // one short sentence: what you could and couldn't see
}`;

/**
 * The text that goes with each clip. `context` is the transcript so far
 * (trimmed to the last CONTEXT_CHARS), so the model can carry a sentence
 * across clips.
 */
export function clipPrompt(context = "", seconds = null) {
	const tail = String(context).slice(-CONTEXT_CHARS);
	const lines = [];
	if (seconds) lines.push(`This clip is about ${seconds} seconds long.`);
	lines.push(
		tail
			? `Transcript so far, from earlier clips (may be wrong; use it only to choose between words that look alike, and don't repeat it): ${JSON.stringify(tail)}`
			: "This is the first clip; nothing has been said yet.",
	);
	lines.push("What was said during this clip? Reply with the JSON object only.");
	return lines.join("\n");
}

const clamp01 = (n) => Math.min(1, Math.max(0, n));
const MAX_WORDS = 40;

/** A word as the model might write it → a clean word, "?" for unreadable, or null. */
function cleanWord(word) {
	if (typeof word !== "string") return null;
	const w = word.trim().toLowerCase();
	if (w === "?" || w === "…" || w === "...") return "?";
	// Letters (any script), apostrophes and inner hyphens: "don't", "x-ray".
	const cleaned = w.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, "");
	if (!cleaned || cleaned.length > 30 || !/^[\p{L}\p{N}'-]+$/u.test(cleaned)) return null;
	return cleaned;
}

/** Normalize the model's words: cleaned, alternatives deduplicated, confidences clamped. */
export function cleanWords(words, fallbackConfidence = 0) {
	if (!Array.isArray(words)) return [];
	const out = [];
	for (const w of words.slice(0, MAX_WORDS)) {
		const word = cleanWord(typeof w === "string" ? w : w?.word);
		if (!word) continue;
		const rawAlts = Array.isArray(w?.alternatives) ? w.alternatives : [];
		const alternatives = [...new Set(rawAlts.map(cleanWord).filter((a) => a && a !== "?" && a !== word))].slice(0, 3);
		const c = Number(w?.confidence);
		const confidence = word === "?" ? 0 : Number.isFinite(c) ? clamp01(c) : fallbackConfidence;
		out.push({ word, alternatives, confidence });
	}
	return out;
}

/**
 * Turn the model's reply into a reading the page can apply. Tolerates prose
 * or code fences around the JSON; anything unparseable becomes an empty,
 * zero-confidence reading (with the raw reply kept for the log) instead of an
 * error, so one odd reply doesn't stop a session.
 */
export function parseLipReading(raw) {
	const empty = { text: "", words: [], speaking: false, confidence: 0, observation: "", viewpoint: "" };
	if (typeof raw !== "string" || !raw.trim()) return { ...empty, unparsed: true };

	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start === -1 || end <= start) return { ...empty, unparsed: true, observation: raw.trim().slice(0, 200) };

	let data;
	try {
		data = JSON.parse(raw.slice(start, end + 1));
	} catch {
		return { ...empty, unparsed: true, observation: raw.trim().slice(0, 200) };
	}

	const overall = Number(data?.confidence);
	const confidence = Number.isFinite(overall) ? clamp01(overall) : 0;
	const words = cleanWords(data?.words, confidence);
	return {
		text: words.map((w) => w.word).join(" "),
		words,
		// Words read count as speaking even if the flag says otherwise.
		speaking: words.length > 0 || data?.speaking === true,
		confidence: words.length ? confidence : 0,
		observation: typeof data?.observation === "string" ? data.observation.slice(0, 300) : "",
		viewpoint: typeof data?.viewpoint === "string" ? data.viewpoint.slice(0, 20) : "",
	};
}
