// Makes the database of what an iPhone sent (phone.js), off the main thread.
//
// in:  { batches: string[], me: string | null }   me: the user's answer, if they were asked
// out: { unsure: string[] } | { db: Uint8Array, cards, count } | { error }

import { loadSqlite } from "./queryDb.js";
import { fillDatabase, parseRecords, whoIsWho } from "./phone.js";

self.onmessage = async ({ data: { batches, me } }) => {
	try {
		const messages = parseRecords(batches);
		if (!messages.length) return self.postMessage({ error: "There were no messages in what your iPhone sent." });
		const who = me ? { me: new Set([me]), blankIsMe: false } : whoIsWho(messages);
		if (who.unsure) return self.postMessage({ unsure: who.unsure });
		const sqlite3 = await loadSqlite();
		const db = new sqlite3.oo1.DB(":memory:", "c");
		const statements = new Map();
		let cards;
		db.transaction(() => {
			cards = fillDatabase((sql, values) => {
				if (!values) return db.exec(sql);
				if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
				statements.get(sql).bind(values).stepReset();
			}, messages, who);
			for (const s of statements.values()) s.finalize();
		});
		const bytes = sqlite3.capi.sqlite3_js_db_export(db);
		db.close();
		self.postMessage({ db: bytes, cards, count: messages.length }, [bytes.buffer]);
	} catch (err) {
		self.postMessage({ error: `Couldn't put your messages together (${err?.message || err}).` });
	}
};
