// Pure pieces of the xrayder function (see ../xrayder.js): the instructions
// the model gets, the per-clip prompt, and parsing what comes back. Kept here
// so they can be tested without OpenAI.

// Netlify's synchronous functions take at most 6 MB of request body. A 3 s
// clip at the bitrate the page records at is well under 1 MB; anything near
// the limit is a client bug, not a clip worth paying to read.
export const MAX_CLIP_BYTES = 5 * 1024 * 1024;

// Only formats MediaRecorder produces. OpenAI's video guide shows MP4; the
// page prefers it and falls back to WebM where the browser can't record MP4.
export const CLIP_TYPES = new Set(["video/mp4", "video/webm"]);

// How much of the transcript so far goes back to the model as context. Enough
// for it to continue a word; not so much the prompt grows with the session.
export const CONTEXT_CHARS = 200;

// History of the prompt, because each fix exposed the next failure:
// 1. "Return empty text if you can't tell" → from behind a phone it never
//    can, so it only described the hands.
// 2. "Always guess, use likely English" → it guessed common words with the
//    right number of letters ("hello", "there") regardless of the taps.
// So now the model never writes the text. It reports each tap's candidate
// keys from where the tap landed, picks one per tap, and decodeTaps() below
// builds the text from those picks. Spelling can only choose between keys
// the video already allows; it can't replace the taps with a word.
export const INSTRUCTIONS = `You are xrayder, a demo of decoding phone typing from video.

The clip comes from a laptop webcam. The person running this demo holds their own phone at an angle where the camera can't see the screen, and types on a standard QWERTY keyboard. Your job is to work out which keys they pressed from the motion of their thumbs and the phone.

The keyboard: it fills roughly the bottom 40% of the screen, nearest the hands. Rows from the top: q w e r t y u i o p / a s d f g h j k l / shift z x c v b n m backspace / then a bottom row with the space bar in the middle and return at the right end. From the typist's point of view q/a/z are on their left, p/l/backspace on their right.

First work out the viewpoint, because it decides how motion maps to keys. Use the phone's edges, the camera bump (the top of the phone) and which thumb is nearer the camera.
- From above, looking down past the top of the phone: the camera faces the typist, so left and right are mirrored in the image (q/a/z side on the image's right). Rows show as reach: a thumb stretched up toward the top of the phone is on the top row; a thumb curled down toward the palm is on the bottom row or space bar.
- From the typist's left side: the q/a/z end of the keyboard is nearest the camera and the left thumb is in clear view; p/l/backspace is the far edge, reached by the right thumb, which is partly hidden. Left-right across the keyboard shows as depth; rows show as height up the phone.
- From the typist's right side: the same, reversed: p/l/backspace is nearest the camera and the right thumb is in clear view.

Then, for each tap in order:
1. Find it: a thumb pressing in and lifting, often with a small dip or tilt of the phone.
2. Say where it landed in keyboard terms (which row; how far across from the typist's left) using only what you see in the video.
3. From that position alone, list the 1 to 4 keys it could have hit, most likely first. Neighbouring keys are fine; they are the uncertainty.
4. Pick one of those keys. You may use spelling and the transcript so far to choose between a tap's candidates, but never pick a key outside that tap's list.

The failure to avoid: deciding on a common word ("hello", "there", "the") and then fitting taps to it. Don't pick the word first. If the taps you located spell nonsense, report nonsense. If you can't tell where a tap landed, give it wide candidates and low confidence; don't drop it or invent its position.

Reply with one JSON object and nothing else, fields in this order:
{
  "viewpoint": "above" | "left side" | "right side" | "other",
  "taps": [
    {
      "where": string,     // e.g. "top row, far left, left thumb"
      "keys": [string],    // candidates, most likely first: single lowercase letters, or "space", "backspace", "shift", "return"
      "pick": string       // one of "keys"
    }
  ],
  "confidence": number,    // 0 to 1: how likely your picks are all right
  "observation": string    // one short sentence: what you could and couldn't see
}`;

/**
 * The text that goes with each clip. `context` is the transcript so far
 * (trimmed to the last CONTEXT_CHARS), so the model can continue a word that
 * spans two clips rather than starting fresh each time.
 */
export function clipPrompt(context = "", seconds = null) {
	const tail = String(context).slice(-CONTEXT_CHARS);
	const lines = [];
	if (seconds) lines.push(`This clip is about ${seconds} seconds long.`);
	lines.push(
		tail
			? `Transcript so far, from earlier clips (may be wrong; use it only to choose between a tap's candidate keys): ${JSON.stringify(tail)}`
			: "This is the first clip; nothing has been typed yet.",
	);
	lines.push("Which keys were pressed during this clip? Reply with the JSON object only.");
	return lines.join("\n");
}

const clamp01 = (n) => Math.min(1, Math.max(0, n));

const SPECIAL_KEYS = new Set(["space", "backspace", "shift", "return"]);

/** A key token as the model might write it → our token, or null if it isn't one. */
function normalizeKey(key) {
	if (typeof key !== "string") return null;
	// Checked before trimming, which would turn both into "".
	if (key === " ") return "space";
	if (key === "\n") return "return";
	const k = key.trim().toLowerCase();
	if (k === "spacebar") return "space";
	if (k === "⌫" || k === "delete" || k === "del") return "backspace";
	if (k === "enter") return "return";
	if (SPECIAL_KEYS.has(k)) return k;
	return /^[a-z]$/.test(k) ? k : null;
}

/**
 * Normalize the model's taps: candidates cleaned, and a pick that isn't
 * among them replaced by the first candidate (the model was told it can't
 * pick outside the list; this enforces it). Taps with no usable keys drop.
 */
export function cleanTaps(taps) {
	if (!Array.isArray(taps)) return [];
	const out = [];
	for (const t of taps.slice(0, 60)) {
		const raw = Array.isArray(t?.keys) ? t.keys : typeof t?.keys === "string" ? t.keys.split("/") : [];
		const keys = [...new Set(raw.map(normalizeKey).filter(Boolean))].slice(0, 4);
		if (!keys.length) continue;
		const wanted = normalizeKey(t?.pick);
		out.push({ keys, pick: wanted && keys.includes(wanted) ? wanted : keys[0] });
	}
	return out;
}

/**
 * Build the clip's text from its taps' picks. A backspace eats a character
 * typed earlier in the same clip, or, if there is none, counts toward
 * `backspaces` (applied to the transcript before this clip's text). Shift
 * capitalizes the next letter.
 */
export function decodeTaps(taps) {
	let text = "";
	let backspaces = 0;
	let shift = false;
	for (const { pick } of taps) {
		if (pick === "backspace") {
			if (text) text = text.slice(0, -1);
			else backspaces++;
		} else if (pick === "shift") {
			shift = true;
		} else if (pick === "space") {
			text += " ";
		} else if (pick === "return") {
			text += "\n";
		} else {
			text += shift ? pick.toUpperCase() : pick;
			shift = false;
		}
	}
	return { text, backspaces };
}

/** How a tap shows in the page's clip log: "e/r/d→e", or just "e" when certain. */
function tapLabel({ keys, pick }) {
	const name = (k) => (k === "space" ? "␣" : k === "backspace" ? "⌫" : k === "shift" ? "⇧" : k === "return" ? "⏎" : k);
	return keys.length === 1 ? name(pick) : `${keys.map(name).join("/")}→${name(pick)}`;
}

/**
 * Turn the model's reply into a reading the page can apply. Tolerates prose
 * or code fences around the JSON; anything unparseable becomes an empty,
 * zero-confidence reading (with the raw reply kept for the log) instead of an
 * error, so one odd reply doesn't stop a session.
 */
export function parseReading(raw) {
	const empty = { text: "", backspaces: 0, confidence: 0, typing: false, observation: "", viewpoint: "", taps: [] };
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

	const taps = cleanTaps(data?.taps);
	const { text, backspaces } = decodeTaps(taps);
	const confidence = Number(data?.confidence);
	return {
		text: text.slice(0, 200),
		backspaces: Math.min(backspaces, 200),
		confidence: taps.length && Number.isFinite(confidence) ? clamp01(confidence) : 0,
		typing: taps.length > 0,
		observation: typeof data?.observation === "string" ? data.observation.slice(0, 300) : "",
		viewpoint: typeof data?.viewpoint === "string" ? data.viewpoint.slice(0, 20) : "",
		taps: taps.map(tapLabel),
	};
}
