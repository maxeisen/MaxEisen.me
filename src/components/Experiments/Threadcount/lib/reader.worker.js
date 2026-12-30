// Reads a dropped chat.db off the main thread, so a large one doesn't freeze
// the page. The file never leaves the browser: this worker reads it into
// memory, and posts back only the arrays readMessages() makes.
//
// in:  { db: File | Uint8Array, wal: File | Uint8Array | null }
//      or { db: { packed: Uint8Array } } from another device (pack.js); "done" then has its cards
//
// "done" brings back the bytes as they were read, for the page to keep.
// Messages may be writing to the originals, and a browser won't read a file
// again once it has changed, but the story and Ask read them later. Bytes and
// not a File: Safari can't read back a File of hundreds of MB made in memory.
// A database over MOST_KEPT comes back as null, and the page keeps its File.
//
// out: { type: "stage", stage } … then { type: "done", result, db, wal } or { type: "error", message }

import { readMessages, NotMessagesError } from "./chatdb.js";
import { unpack } from "./pack.js";
import { bytesOf, isUnreadable, MOST_KEPT } from "./files.js";

self.onmessage = async ({ data: { db, wal } }) => {
	const stage = (s) => self.postMessage({ type: "stage", stage: s });
	try {
		stage("Opening the file");
		if (db.packed) {
			const { data, cards } = await unpack(db.packed);
			return self.postMessage({ type: "done", result: data, cards, db, wal: null }, [data.date.buffer, data.fromMe.buffer, data.handle.buffer]);
		}
		const bytes = await bytesOf(db);
		const walBytes = await bytesOf(wal);
		const result = readMessages(bytes, { wal: walBytes, onStage: stage });
		const buffers = [result.date.buffer, result.fromMe.buffer, result.handle.buffer];
		const keep = bytes.length <= MOST_KEPT;
		if (keep) buffers.push(bytes.buffer);
		if (walBytes) buffers.push(walBytes.buffer);
		self.postMessage({ type: "done", result, db: keep ? bytes : null, wal: walBytes }, buffers);
	} catch (err) {
		const message =
			err instanceof NotMessagesError
				? err.message
				: err instanceof RangeError
					? "This file is too big for the browser to hold in memory."
					: isUnreadable(err)
						? "Your browser wasn't allowed to read that file. Copy it to your Desktop, then drop the copy here."
						: `Couldn't read this file (${err?.message || err}).`;
		self.postMessage({ type: "error", message });
	}
};
