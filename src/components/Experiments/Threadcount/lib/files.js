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
