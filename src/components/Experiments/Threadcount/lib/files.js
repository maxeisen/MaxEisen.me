// Sorting out what was dropped: the Messages database, its -wal, a vCard of
// contacts. Anything else that isn't obviously something else is taken to be
// the database (an iPhone backup's copy has no extension at all), and the
// database reader says so if it isn't.

/**
 * @param {File[]} files
 * @returns {{ db: File | null, wal: File | null, vcards: File[] }}
 */
export function sortFiles(files) {
	const out = { db: null, wal: null, vcards: [] };
	const dbs = [];
	for (const f of files) {
		const name = f.name.toLowerCase();
		if (name.endsWith(".vcf") || name.endsWith(".vcard")) out.vcards.push(f);
		else if (name.endsWith("-wal")) out.wal = f;
		else if (name.endsWith("-shm") || name.startsWith(".")) continue;
		else dbs.push(f);
	}
	// More than one candidate: the one named like Messages' own, else the largest.
	out.db = dbs.find((f) => /^(chat|sms)\.db$/i.test(f.name)) ?? dbs.sort((a, b) => b.size - a.size)[0] ?? null;
	// A -wal belongs only to its own database.
	if (out.wal && out.db && out.wal.name.toLowerCase() !== `${out.db.name.toLowerCase()}-wal`) out.wal = null;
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
