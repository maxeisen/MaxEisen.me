// Reads a dropped chat.db off the main thread, so a large one doesn't freeze
// the page. The file never leaves the browser: this worker reads it into
// memory, and posts back only the arrays readMessages() makes.
//
// in:  { db: File, wal: File | null }
//
// "done" brings back a copy of the files as they were read. Messages may be
// writing to the originals, and a browser won't read a file again once it has
// changed, but the story and Ask read them later.
//
// out: { type: "stage", stage } … then { type: "done", result, db, wal } or { type: "error", message }

import { readMessages, NotMessagesError } from "./chatdb.js";

self.onmessage = async ({ data: { db, wal } }) => {
	const stage = (s) => self.postMessage({ type: "stage", stage: s });
	try {
		stage("Opening the file");
		const bytes = new Uint8Array(await db.arrayBuffer());
		const walBytes = wal ? new Uint8Array(await wal.arrayBuffer()) : null;
		const result = readMessages(bytes, { wal: walBytes, onStage: stage });
		const copy = (file, contents) => new File([contents], file.name);
		self.postMessage({ type: "done", result, db: copy(db, bytes), wal: wal && copy(wal, walBytes) }, [result.date.buffer, result.fromMe.buffer, result.handle.buffer]);
	} catch (err) {
		const message =
			err instanceof NotMessagesError
				? err.message
				: err instanceof RangeError
					? "This file is too big for the browser to hold in memory."
					: err?.name === "NotReadableError" || err?.name === "NotAllowedError"
						? "Your browser wasn't allowed to read that file. Copy it to your Desktop, then drop the copy here."
						: `Couldn't read this file (${err?.message || err}).`;
		self.postMessage({ type: "error", message });
	}
};
