// Sorting out what was dropped: the Messages database, its -wal, contacts
// (a vCard, or an address book database). Anything else that isn't obviously
// something else is taken to be the database, and the database reader says
// so if it isn't. Out of a folder, only files known by name count.

import { BACKUP_CONTACTS, BACKUP_FILE } from "./device.js";

const MESSAGES = new RegExp(`^(chat\\.db|sms\\.db|${BACKUP_FILE})$`, "i");
const CONTACTS = new RegExp(`^(AddressBook-v\\d+\\.abcddb|AddressBook\\.sqlitedb|${BACKUP_CONTACTS})$`, "i");

/**
 * @param {(File | { file: File, dir: string, folder?: Function })[]} items  dir: where it was, if it came out of a folder
 * @returns {{ db: File | null, wal: File | null, vcards: File[], books: { db: File, wal: File | null }[], folder: Function | null }}
 *   folder: opens more files from the one the database was in (folders.js)
 *   books: address book databases, one for each account
 */
export function sortFiles(items) {
	const out = { db: null, wal: null, vcards: [], books: [], folder: null };
	const dbs = [];
	const bookWals = new Map(); // where, and what it's for → the -wal
	for (const item of items) {
		const { file: f, dir } = item instanceof File ? { file: item, dir: null } : item;
		const name = f.name.toLowerCase();
		const base = name.replace(/-wal$/, "");
		if (CONTACTS.test(base)) {
			if (base === name) out.books.push({ db: f, wal: `${dir}/${name}` });
			else bookWals.set(`${dir}/${base}`, f);
		} else if (dir !== null && !MESSAGES.test(base)) continue;
		else if (name.endsWith(".vcf") || name.endsWith(".vcard")) out.vcards.push(f);
		else if (name.endsWith("-wal")) out.wal = f;
		else if (name.endsWith("-shm") || name.startsWith(".")) continue;
		else dbs.push(f);
	}
	out.books = out.books.map((b) => ({ db: b.db, wal: bookWals.get(b.wal) ?? null }));
	// More than one candidate: the one named like Messages' own, else the largest.
	out.db = dbs.find((f) => MESSAGES.test(f.name)) ?? dbs.sort((a, b) => b.size - a.size)[0] ?? null;
	// A -wal belongs only to its own database.
	if (out.wal && out.db && out.wal.name.toLowerCase() !== `${out.db.name.toLowerCase()}-wal`) out.wal = null;
	out.folder = items.find((i) => i.file && i.file === out.db)?.folder ?? null;
	return out;
}

/** Above this the page keeps the File, not its bytes: at 1.6 GB a copy crashes Safari. */
export const MOST_KEPT = 500 * 2 ** 20;

/** Why a File that was read once can't be read again. */
export const CHANGED = "Messages has changed this file since you opened it. Click Start over, then choose it again.";
export const isUnreadable = (err) => err?.name === "NotReadableError" || err?.name === "NotAllowedError" || err?.name === "NotFoundError";

/**
 * What a worker was handed, as bytes: a File just picked, or the bytes the
 * page kept from reading one (see reader.worker.js).
 * @param {File | Uint8Array | null} source
 */
export async function bytesOf(source) {
	if (!source || source instanceof Uint8Array) return source ?? null;
	return new Uint8Array(await source.arrayBuffer());
}
