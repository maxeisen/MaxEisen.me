// Names for handles, from a vCard export (Contacts → select all → File →
// Export → Export vCard…). chat.db only has numbers and emails; this is how
// they become people. Several handles on one card become one person.

import { handleKey } from "./handles.js";

/** [{ name, keys: string[] }] from the text of a .vcf file. */
export function parseVcards(text) {
	// Unfold: a line starting with a space or tab continues the one before.
	const lines = String(text).replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
	const cards = [];
	let card = null;
	for (const line of lines) {
		const colon = line.indexOf(":");
		if (colon < 0) continue;
		// "item1.TEL;type=CELL" → "TEL"
		const prop = line.slice(0, colon).split(";")[0].split(".").pop().toUpperCase();
		const value = line.slice(colon + 1);
		if (prop === "BEGIN" && /^vcard$/i.test(value.trim())) card = { fn: "", n: "", org: "", keys: new Set() };
		else if (!card) continue;
		else if (prop === "END") {
			const name = card.fn || card.n || card.org;
			if (name && card.keys.size) cards.push({ name, keys: [...card.keys] });
			card = null;
		} else if (prop === "FN") card.fn = unescape(value);
		else if (prop === "N") {
			const [family = "", given = ""] = value.split(";").map(unescape);
			card.n = [given, family].filter(Boolean).join(" ");
		} else if (prop === "ORG") card.org = unescape(value.split(";")[0]);
		else if (prop === "TEL" || prop === "EMAIL") {
			const key = handleKey(unescape(value).replace(/^tel:/i, ""));
			if (key) card.keys.add(key);
		}
	}
	return cards;
}

function unescape(v) {
	return v.replace(/\\([,;\\nN])/g, (_, c) => (c === "n" || c === "N" ? " " : c)).trim();
}

/**
 * Group handles into people. Handles on one card share a person and take its
 * name; the rest are each their own person, named by their handle.
 *
 * @param {{ key: string, ids: string[] }[]} handles  readMessages().handles
 * @param {{ name: string, keys: string[] }[]} cards
 * @returns {{ personOf: Int32Array, people: { name: string, handles: string[], named: boolean }[] }}
 */
export function groupPeople(handles, cards = []) {
	const cardOf = new Map();
	cards.forEach((c, i) => c.keys.forEach((k) => cardOf.has(k) || cardOf.set(k, i)));
	const people = [];
	const personOfCard = new Map();
	const personOf = new Int32Array(handles.length);
	handles.forEach((h, i) => {
		const c = cardOf.get(h.key);
		if (c === undefined) {
			personOf[i] = people.length;
			people.push({ name: h.ids[0], handles: [...h.ids], named: false });
			return;
		}
		let p = personOfCard.get(c);
		if (p === undefined) {
			p = people.length;
			personOfCard.set(c, p);
			people.push({ name: cards[c].name, handles: [], named: true });
		}
		people[p].handles.push(...h.ids);
		personOf[i] = p;
	});
	return { personOf, people };
}
