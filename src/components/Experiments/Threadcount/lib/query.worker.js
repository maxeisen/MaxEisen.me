// Holds the "Ask" database (queryDb.js) for as long as the page wants it,
// and runs SQL against it. Like reader.worker.js, it reads the dropped file
// here in the tab; nothing it holds is sent anywhere.
//
// in:  { type: "load", db: File | Uint8Array, wal: Uint8Array | null, names: [key, name][], groups: [chat_id, name][] }
//      { type: "names", names, groups }
//      { type: "run", id, sql, selected: string[], selectedChats: number[] }
// out: { type: "stage", stage }
//      { type: "ready", count } | { type: "error", message }   (after load)
//      { type: "result", id, columns, rows, truncated, ms } | { type: "failed", id, message }

import { openChat, queryRows, chatMemberRows, tapbackRows, NotMessagesError } from "./chatdb.js";
import { bytesOf, isUnreadable, CHANGED } from "./files.js";
import { askRows, unpack } from "./pack.js";
import { loadSqlite, createQueryDb } from "./queryDb.js";

let qdb = null;

self.onmessage = async ({ data: msg }) => {
	if (msg.type === "load") {
		const stage = (s) => self.postMessage({ type: "stage", stage: s });
		try {
			stage("Loading SQLite");
			const sqlite3 = await loadSqlite();
			stage("Reading your messages");
			let tables;
			if (msg.db.packed) tables = askRows(await unpack(msg.db.packed));
			else {
				const chat = openChat(await bytesOf(msg.db), { wal: await bytesOf(msg.wal) });
				tables = { rows: queryRows(chat), members: chatMemberRows(chat), tapbacks: tapbackRows(chat) };
			}
			stage("Building the tables to ask");
			qdb?.close();
			qdb = createQueryDb(sqlite3, tables);
			if (msg.names?.length || msg.groups?.length) qdb.setNames(msg.names ?? [], msg.groups);
			self.postMessage({ type: "ready", count: qdb.count });
		} catch (err) {
			const message = err instanceof NotMessagesError ? err.message : isUnreadable(err) ? CHANGED : `Couldn't get your messages ready to ask about (${err?.message || err}).`;
			self.postMessage({ type: "error", message });
		}
	} else if (msg.type === "names") {
		qdb?.setNames(msg.names ?? [], msg.groups);
	} else if (msg.type === "run") {
		try {
			if (!qdb) throw new Error("The messages aren't loaded yet.");
			const out = qdb.run(msg.sql, { selected: msg.selected ?? [], selectedChats: msg.selectedChats ?? [] });
			self.postMessage({ type: "result", id: msg.id, ...out });
		} catch (err) {
			self.postMessage({ type: "failed", id: msg.id, message: String(err?.message || err) });
		}
	}
};
