// Names for handles, straight from an address book database: Contacts' own
// on a Mac (AddressBook-v22.abcddb, one for each account), or the one in an
// iPhone backup (AddressBook.sqlitedb). Gives the same cards parseVcards()
// does, without anyone having to export a vCard.

import { openDatabase } from "./sqlite.js";
import { handleKey } from "./handles.js";

const PHONE = 3; // ABMultiValue.property
const EMAIL = 4;

/** [{ name, keys }] from one database; [] if it isn't an address book. */
function readCards(bytes, wal) {
	const db = openDatabase(bytes, { wal });
	const tables = new Set(db.tables().map((t) => t.toLowerCase()));
	const people = new Map(); // row id → card
	const person = ([id, first, last, org]) => {
		const name = [first, last].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ") || String(org ?? "").trim();
		if (name) people.set(id, { name, keys: new Set() });
	};
	const add = (id, value) => {
		const key = handleKey(value);
		if (key) people.get(id)?.keys.add(key);
	};
	if (tables.has("zabcdrecord")) {
		for (const r of db.rows("ZABCDRECORD", ["Z_PK", "ZFIRSTNAME", "ZLASTNAME", "ZORGANIZATION"])) person(r);
		if (tables.has("zabcdphonenumber")) for (const [id, v] of db.rows("ZABCDPHONENUMBER", ["ZOWNER", "ZFULLNUMBER"])) add(id, v);
		if (tables.has("zabcdemailaddress")) for (const [id, v] of db.rows("ZABCDEMAILADDRESS", ["ZOWNER", "ZADDRESS"])) add(id, v);
	} else if (tables.has("abperson") && tables.has("abmultivalue")) {
		for (const r of db.rows("ABPerson", ["rowid", "First", "Last", "Organization"])) person(r);
		for (const [id, property, v] of db.rows("ABMultiValue", ["record_id", "property", "value"])) if (property === PHONE || property === EMAIL) add(id, v);
	}
	return [...people.values()].filter((p) => p.keys.size).map((p) => ({ name: p.name, keys: [...p.keys] }));
}

/**
 * Cards from every account's database. Someone in two accounts (iCloud and
 * Google, say) becomes one card, going by their name.
 *
 * @param {{ bytes: Uint8Array, wal?: Uint8Array | null }[]} books
 * @returns {{ name: string, keys: string[] }[]}
 */
export function contactCards(books) {
	const byName = new Map();
	const out = [];
	for (const { bytes, wal = null } of books) {
		const here = readCards(bytes, wal);
		for (const card of here) {
			const same = byName.get(card.name.toLowerCase());
			if (same) same.keys = [...new Set([...same.keys, ...card.keys])];
			else out.push(card);
		}
		// Only now: two people with one name in the same account stay two.
		for (const card of here) if (!byName.has(card.name.toLowerCase())) byName.set(card.name.toLowerCase(), card);
	}
	return out;
}
