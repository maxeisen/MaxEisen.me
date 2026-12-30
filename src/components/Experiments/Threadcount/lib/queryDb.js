// The database "Ask" runs SQL against: SQLite itself (the official
// WebAssembly build), in memory, holding the plain tables described in
// netlify/functions/_shared/threadcount.js and built from chat.db by
// queryRows(). The model writes SQL for those tables, never for chat.db's
// own, which are hard to query (dates in nanoseconds since 2001, text often
// inside an archived NSAttributedString, people three joins away).
//
// SQL from the model runs only if it's one read-only statement: checkSql()
// looks at the text, then SQLite's own sqlite3_stmt_readonly() at the
// compiled statement, and the connection is query_only besides. It's the
// user's own in-memory copy either way, but a query should never change the
// answers the next one gets.

import { SCHEMA } from "../../../../../netlify/functions/_shared/threadcount.js";
import { handleKey } from "./handles.js";

export const MAX_ROWS = 500;

/** Load SQLite. Only "Ask" needs it, so it's fetched on first use. */
export async function loadSqlite() {
	const { default: init } = await import("@sqlite.org/sqlite-wasm");
	return init({ print: () => {}, printErr: () => {} });
}

/** 1 if two handles (any spelling) are the same number or address. */
export function samePerson(a, b) {
	const ka = handleKey(a);
	return ka !== "" && ka === handleKey(b);
}

/** Whole-word, case-insensitive occurrences of `word` (or a phrase) in `text`. */
export function countWord(text, word) {
	const w = String(word ?? "").trim();
	if (!text || !w) return 0;
	const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
	// \b only knows ASCII word characters; these lookarounds know letters in
	// any script, so "café" and "любовь" count too.
	const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "giu");
	return String(text).match(re)?.length ?? 0;
}

/**
 * Whether `sql` is a single SELECT (or WITH … SELECT). Returns an error
 * message, or null if it's fine to prepare.
 */
export function checkSql(sql) {
	const text = String(sql ?? "");
	// Blank out comments and quoted text so a ';' or a keyword inside a
	// string doesn't count.
	const bare = text
		.replace(/--[^\n]*/g, " ")
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/'(?:[^']|'')*'/g, "''")
		.replace(/"(?:[^"]|"")*"/g, '""')
		.replace(/`[^`]*`/g, "``")
		.replace(/\[[^\]]*\]/g, "[]")
		.trim()
		.replace(/;\s*$/, "");
	if (!bare) return "There's no query to run.";
	if (bare.includes(";")) return "Only one statement can run at a time.";
	if (!/^(select|with)\b/i.test(bare)) return "Only SELECT queries can run here.";
	return null;
}

/**
 * Build the database. `rows` are queryRows() output; `members` are
 * chatMemberRows() output, `tapbacks` tapbackRows().
 *
 * @param {any} sqlite3  from loadSqlite()
 */
export function createQueryDb(sqlite3, { rows, members = [], tapbacks = [] }) {
	const db = new sqlite3.oo1.DB(":memory:", "c");
	let selected = new Set();
	let selectedChats = new Set();

	db.createFunction({ name: "same_person", arity: 2, deterministic: true, xFunc: (_ctx, a, b) => (samePerson(a, b) ? 1 : 0) });
	db.createFunction({ name: "selected_person", arity: 1, xFunc: (_ctx, h) => (h != null && selected.has(handleKey(h)) ? 1 : 0) });
	db.createFunction({ name: "selected_group", arity: 1, xFunc: (_ctx, chat) => (chat != null && selectedChats.has(Number(chat)) ? 1 : 0) });
	db.createFunction({ name: "count_word", arity: 2, deterministic: true, xFunc: (_ctx, text, word) => countWord(text, word) });
	db.createFunction({ name: "handle_key", arity: 1, deterministic: true, xFunc: (_ctx, h) => handleKey(h) });

	db.exec(SCHEMA);
	let count = 0;
	db.transaction(() => {
		const insert = db.prepare("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
		try {
			for (const row of rows) {
				insert.bind(row).stepReset();
				count++;
			}
		} finally {
			insert.finalize();
		}
		const member = db.prepare("INSERT INTO chat_members (chat_id, handle) VALUES (?, ?)");
		try {
			for (const row of members) member.bind(row).stepReset();
		} finally {
			member.finalize();
		}
		const tapback = db.prepare("INSERT INTO tapbacks VALUES (?, ?, ?, ?, ?)");
		try {
			for (const row of tapbacks) tapback.bind(row).stepReset();
		} finally {
			tapback.finalize();
		}
	});
	db.exec(`
		CREATE INDEX messages_sent_at ON messages (sent_at);
		CREATE INDEX messages_handle ON messages (handle);
		CREATE INDEX messages_chat ON messages (chat_id);
		CREATE INDEX tapbacks_message ON tapbacks (message_id);
		PRAGMA query_only = 1;
	`);

	return {
		count,

		/**
		 * Fill in contact_name from a contacts file: pairs of [handleKey, name].
		 * Pass [] to clear them. groups: [chat_id, what the page calls that
		 * group], so one without a name can be asked about and recognized.
		 */
		setNames(pairs, groups = []) {
			db.exec("PRAGMA query_only = 0");
			try {
				db.transaction(() => {
					db.exec("DROP TABLE IF EXISTS temp.names; CREATE TEMP TABLE names (key TEXT PRIMARY KEY, name TEXT)");
					const ins = db.prepare("INSERT OR IGNORE INTO temp.names VALUES (?, ?)");
					try {
						for (const pair of pairs) ins.bind(pair).stepReset();
					} finally {
						ins.finalize();
					}
					db.exec(`
						UPDATE messages SET contact_name = (SELECT name FROM temp.names WHERE key = handle_key(messages.handle));
						UPDATE chat_members SET contact_name = (SELECT name FROM temp.names WHERE key = handle_key(chat_members.handle));
						UPDATE tapbacks SET contact_name = (SELECT name FROM temp.names WHERE key = handle_key(tapbacks.handle));
						DROP TABLE temp.names;
					`);
					const group = db.prepare("UPDATE messages SET group_name = ? WHERE chat_id = ? AND is_group = 1");
					try {
						for (const [chat, name] of groups) group.bind([name, chat]).stepReset();
					} finally {
						group.finalize();
					}
				});
			} finally {
				db.exec("PRAGMA query_only = 1");
			}
		},

		/**
		 * Run one read-only query.
		 *
		 * @param {string} sql
		 * @param {{ selected?: string[], selectedChats?: number[], maxRows?: number }} [opts]
		 *   selected: handle keys of the person picked on the page;
		 *   selectedChats: chat ids of the group picked
		 * @returns {{ columns: string[], rows: any[][], truncated: boolean, ms: number }}
		 */
		run(sql, { selected: keys = [], selectedChats: chats = [], maxRows = MAX_ROWS } = {}) {
			const problem = checkSql(sql);
			if (problem) throw new Error(problem);
			selected = new Set(keys);
			selectedChats = new Set(chats);
			const started = performance.now();
			const stmt = db.prepare(sql);
			try {
				if (!sqlite3.capi.sqlite3_stmt_readonly(stmt.pointer)) throw new Error("Only queries that read can run here.");
				const columns = stmt.getColumnNames();
				const rows = [];
				let truncated = false;
				while (stmt.step()) {
					if (rows.length >= maxRows) {
						truncated = true;
						break;
					}
					rows.push(stmt.get([]));
				}
				return { columns, rows, truncated, ms: performance.now() - started };
			} finally {
				stmt.finalize();
			}
		},

		close() {
			db.close();
		},
	};
}
