// Test helper: build a real SQLite file with node:sqlite and hand back its
// bytes (and its -wal, when the database is left in WAL mode), so the reader
// is checked against SQLite itself rather than against files we made up.
//
// node:sqlite is in Node 22.5+; on an older Node, `sqlite` is null and the
// suites that need it skip.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const sqlite = await import("node:sqlite").catch(() => null);

/**
 * Run `build(db)` against a fresh database file and return its bytes.
 *
 * @param {(db: import("node:sqlite").DatabaseSync) => void} build
 * @param {{ wal?: boolean, pageSize?: number }} [opts]
 *   wal: leave writes in an un-checkpointed -wal file, the way a copy taken
 *   while Messages is running has them
 */
export function makeDb(build, { wal = false, pageSize = 4096 } = {}) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "threadcount-"));
	const file = path.join(dir, "test.db");
	const db = new sqlite.DatabaseSync(file);
	try {
		// No fsync: these files are thrown away, and syncing every insert made
		// the bigger tests take seconds on CI runners' disks.
		db.exec(`PRAGMA page_size = ${pageSize}; PRAGMA synchronous = OFF;`);
		if (wal) db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
		build(db);
		// Read while the connection is still open: closing would checkpoint
		// the WAL into the main file.
		const bytes = new Uint8Array(fs.readFileSync(file));
		const walFile = `${file}-wal`;
		const walBytes = fs.existsSync(walFile) ? new Uint8Array(fs.readFileSync(walFile)) : null;
		return { bytes, wal: walBytes };
	} finally {
		db.close();
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

// Messages' tables, trimmed to the columns threadcount reads plus a couple
// it doesn't (text, attributedBody) sitting before them the way they do in a
// real chat.db, so a long message pushes date and is_from_me into overflow.
export const CHAT_SCHEMA = `
CREATE TABLE handle (ROWID INTEGER PRIMARY KEY AUTOINCREMENT UNIQUE, id TEXT NOT NULL, country TEXT, service TEXT NOT NULL, uncanonicalized_id TEXT, person_centric_id TEXT, UNIQUE (id, service));
CREATE TABLE chat (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, style INTEGER, state INTEGER, chat_identifier TEXT, service_name TEXT, display_name TEXT, group_id TEXT);
CREATE TABLE chat_handle_join (chat_id INTEGER REFERENCES chat (ROWID) ON DELETE CASCADE, handle_id INTEGER REFERENCES handle (ROWID) ON DELETE CASCADE, UNIQUE(chat_id, handle_id));
CREATE TABLE chat_message_join (chat_id INTEGER REFERENCES chat (ROWID) ON DELETE CASCADE, message_id INTEGER REFERENCES message (ROWID) ON DELETE CASCADE, message_date INTEGER DEFAULT 0, PRIMARY KEY (chat_id, message_id));
CREATE TABLE message (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, text TEXT, replace INTEGER DEFAULT 0, handle_id INTEGER DEFAULT 0, subject TEXT, attributedBody BLOB, type INTEGER DEFAULT 0, service TEXT, date INTEGER, date_read INTEGER, date_delivered INTEGER, is_from_me INTEGER DEFAULT 0, item_type INTEGER DEFAULT 0, associated_message_guid TEXT DEFAULT NULL, associated_message_type INTEGER DEFAULT 0, associated_message_emoji TEXT DEFAULT NULL, cache_has_attachments INTEGER DEFAULT 0);
CREATE TABLE attachment (ROWID INTEGER PRIMARY KEY AUTOINCREMENT UNIQUE, guid TEXT UNIQUE, created_date INTEGER DEFAULT 0, filename TEXT, uti TEXT, mime_type TEXT, transfer_name TEXT, total_bytes INTEGER DEFAULT 0, is_sticker INTEGER DEFAULT 0, hide_attachment INTEGER DEFAULT 0);
CREATE TABLE message_attachment_join (message_id INTEGER REFERENCES message (ROWID) ON DELETE CASCADE, attachment_id INTEGER REFERENCES attachment (ROWID) ON DELETE CASCADE, UNIQUE(message_id, attachment_id));
`;

const APPLE_EPOCH_MS = Date.UTC(2001, 0, 1);
/** Unix ms → a chat.db date (nanoseconds since 2001). */
export const toAppleNs = (ms) => BigInt(Math.round(ms - APPLE_EPOCH_MS)) * 1_000_000n;

/**
 * An attributedBody blob the way Messages archives one (NSArchiver
 * typedstream), trimmed to what matters: the header, the class chain, then
 * the string with its length.
 */
export function attributedBody(text) {
	const enc = new TextEncoder();
	const bytes = enc.encode(text);
	const n = bytes.length;
	const len = n < 0x80 ? [n] : n < 0x8000 ? [0x81, n & 255, n >> 8] : [0x82, n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
	return Uint8Array.from([
		0x04, 0x0b, ...enc.encode("streamtyped"), 0x81, 0xe8, 0x03, 0x84, 0x01, 0x40, 0x84, 0x84, 0x84, 0x12,
		...enc.encode("NSAttributedString"), 0x00, 0x84, 0x84, 0x08, ...enc.encode("NSObject"), 0x00, 0x85, 0x92, 0x84, 0x84, 0x84, 0x08,
		...enc.encode("NSString"), 0x01, 0x94, 0x84, 0x01, 0x2b, ...len, ...bytes,
		0x86, 0x84, 0x02, 0x69, 0x49, 0x01, 0x05, 0x92, 0x84, 0x84, 0x84, 0x0c, ...enc.encode("NSDictionary"), 0x00,
	]);
}
