// Holds the words of your one-on-one messages and tells the story of one
// person at a time. Reading them is slower than reader.worker.js's counts,
// so it happens here, after the numbers are up. Nothing is sent anywhere.
//
// in:  { type: "load", db: File, wal: File | null } | { type: "demo", now }
//      { type: "story", id, keys: string[], now }
//      { type: "quiz", id, keys: string[] }
// out: { type: "story", id, story } | { type: "quiz", id, rounds } | { type: "error", message }

import { openChat, storyRows } from "./chatdb.js";
import { buildStory } from "./story.js";
import { buildQuiz } from "./quiz.js";
import { makeDemo } from "./demo.js";

let rows = null; // Promise of storyRows()

async function load({ db, wal }) {
	const bytes = new Uint8Array(await db.arrayBuffer());
	const walBytes = wal ? new Uint8Array(await wal.arrayBuffer()) : null;
	return storyRows(openChat(bytes, { wal: walBytes }));
}

self.onmessage = async ({ data: msg }) => {
	try {
		if (msg.type === "demo") rows = Promise.resolve(makeDemo(msg.now).rows);
		else if (msg.type === "load") await (rows = load(msg));
		else if (msg.type === "story") {
			const story = buildStory(await rows, msg.keys, { now: msg.now });
			self.postMessage({ type: "story", id: msg.id, story });
		} else if (msg.type === "quiz") {
			self.postMessage({ type: "quiz", id: msg.id, rounds: buildQuiz(await rows, msg.keys) });
		}
	} catch (err) {
		self.postMessage({ type: "error", message: `Couldn't read the words in your messages (${err?.message || err}).` });
	}
};
