// Handles are how Messages names the other side of a chat: a phone number or
// an email address, written however the carrier or the contact card had it.
// handleKey() reduces one to a form two spellings of the same number share,
// so "+1 (416) 555-0100", "14165550100" and "416-555-0100" all meet.

/** A comparable key for a phone number or email, or "" if there's nothing to it. */
export function handleKey(raw) {
	const s = String(raw ?? "").trim();
	if (!s) return "";
	if (s.includes("@")) return s.toLowerCase().replace(/^mailto:/, "");
	const digits = s.replace(/\D/g, "");
	// The last ten digits: a national number without its country code or
	// trunk prefix, for North American and most other numbers. Short codes
	// keep everything they have.
	if (digits.length >= 10) return digits.slice(-10);
	return digits || s.toLowerCase();
}

/** A handle as a person would want to read it: North American numbers formatted, the rest as stored. */
export function displayHandle(raw) {
	const s = String(raw ?? "").trim();
	const m = s.match(/^(?:\+1)?(\d{3})(\d{3})(\d{4})$/);
	return m ? `(${m[1]}) ${m[2]}-${m[3]}` : s;
}
