// A message's words. Older rows have them in message.text; since macOS 13
// and iOS 16, text is often NULL and the words live only in attributedBody,
// an NSAttributedString archived with NSArchiver's "typedstream" format.
//
// Decoding all of typedstream is a project of its own. The string is the
// first object in the archive, though, and is stored the same way every
// time: the class name "NSString" (or "NSMutableString"), a few bytes of
// type information ending in "+", a length, then that many bytes of UTF-8.
// The length is one byte if under 0x80; 0x81 means a 2-byte and 0x82 a
// 4-byte little-endian length follows.

const OBJECT_REPLACEMENT = /￼/g; // where an attachment sits in the text
const utf8 = new TextDecoder("utf-8");

function indexOf(bytes, needle, from = 0) {
	outer: for (let i = from; i <= bytes.length - needle.length; i++) {
		for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
		return i;
	}
	return -1;
}

const NSSTRING = new TextEncoder().encode("NSString");
const NSMUTABLESTRING = new TextEncoder().encode("NSMutableString");

/** The string inside an attributedBody blob, or null. */
export function decodeAttributedBody(blob) {
	if (!(blob instanceof Uint8Array) || blob.length < 16) return null;
	let at = indexOf(blob, NSSTRING);
	let len = NSSTRING.length;
	if (at < 0) {
		at = indexOf(blob, NSMUTABLESTRING);
		len = NSMUTABLESTRING.length;
	}
	if (at < 0) return null;
	// The type information after the class name ends at the first "+".
	let i = at + len;
	const stop = Math.min(blob.length, i + 16);
	while (i < stop && blob[i] !== 0x2b) i++;
	if (i >= stop) return null;
	i++;
	let size;
	const lead = blob[i];
	if (lead === 0x81) {
		size = blob[i + 1] | (blob[i + 2] << 8);
		i += 3;
	} else if (lead === 0x82) {
		size = (blob[i + 1] | (blob[i + 2] << 8) | (blob[i + 3] << 16) | (blob[i + 4] << 24)) >>> 0;
		i += 5;
	} else if (lead < 0x80) {
		size = lead;
		i += 1;
	} else {
		return null;
	}
	if (i + size > blob.length) return null;
	return utf8.decode(blob.subarray(i, i + size));
}

/** What a message said, from whichever column has it; null if nothing. */
export function messageText(text, attributedBody) {
	const raw = typeof text === "string" && text.length ? text : decodeAttributedBody(attributedBody);
	if (raw === null || raw === undefined) return null;
	const clean = raw.replace(OBJECT_REPLACEMENT, "").trim();
	return clean || null;
}
