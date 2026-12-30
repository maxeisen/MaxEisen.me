// Holds the words of your one-on-one messages and answers questions about
// them (words.js is the page's side). Reading them is slower than
// reader.worker.js's counts, so it happens here, after the numbers are up.
// Nothing is sent anywhere.
//
// in:  { type: "load", db: File, wal: File | null } | { type: "demo", now }   first, once
//      { type: "story", id, keys, now }     → buildStory()
//      { type: "quiz", id, keys }           → buildQuiz()
//      { type: "conversation", id, keys }   → conversation()
//      { type: "locate", id, messages: { id, text }[] } → locate()
// out: { id, result } | { id, error }

import { openChat, storyRows } from "./chatdb.js";
import { buildStory } from "./story.js";
import { buildQuiz } from "./quiz.js";
import { conversation, locate } from "./conversation.js";
import { makeDemo } from "./demo.js";

let rows = null; // Promise of storyRows()

async function load({ db, wal }) {
	const bytes = new Uint8Array(await db.arrayBuffer());
	const walBytes = wal ? new Uint8Array(await wal.arrayBuffer()) : null;
	return storyRows(openChat(bytes, { wal: walBytes }));
}

const ANSWERS = {
	story: (all, { keys, now }) => buildStory(all, keys, { now }),
	quiz: (all, { keys }) => buildQuiz(all, keys),
	conversation: (all, { keys }) => conversation(all, keys),
	locate: (all, { messages }) => locate(all, messages),
};

self.onmessage = async ({ data: msg }) => {
	if (msg.type === "demo") rows = Promise.resolve(makeDemo(msg.now).rows);
	else if (msg.type === "load") {
		rows = load(msg);
		rows.catch(() => {}); // reported to whoever asks
	} else {
		try {
			self.postMessage({ id: msg.id, result: ANSWERS[msg.type](await rows, msg) });
		} catch (err) {
			self.postMessage({ id: msg.id, error: `Couldn't read the words in your messages (${err?.message || err}).` });
		}
	}
};
