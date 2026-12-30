// Holds the words of your messages and answers questions about
// them (words.js is the page's side). Reading them is slower than
// reader.worker.js's counts, so it happens here, after the numbers are up.
// Nothing is sent anywhere.
//
// in:  { type: "load", db: File | Uint8Array, wal: Uint8Array | null } | { type: "demo", now }   first, once
//      { type: "story", id, keys, now }     → buildStory()
//      { type: "quiz", id, keys }           → buildQuiz()
//      { type: "groups", id }               → groupList()
//      { type: "awards", id, group, who, now } → buildAwards()
//      { type: "groupQuiz", id, group, who }   → buildGroupQuiz()
//      { type: "conversation", id, keys } or { …, group } → conversation()
//      { type: "locate", id, messages: { id, text }[] } → locate()
//      { type: "pack", id, data, cards }    → pack(), to send to a phone
//      db can be { packed }, on a phone (pack.js)
//      group: a group's id; who: [handle key, person] pairs
// out: { id, result } | { id, error }

import { openChat, wordRows } from "./chatdb.js";
import { bytesOf, isUnreadable, CHANGED } from "./files.js";
import { buildStory } from "./story.js";
import { buildAwards, groupList } from "./group.js";
import { buildQuiz, buildGroupQuiz } from "./quiz.js";
import { conversation, locate } from "./conversation.js";
import { makeDemo } from "./demo.js";
import { pack, unpack } from "./pack.js";

let rows = null; // Promise of wordRows()

async function load({ db, wal }) {
	if (db.packed) return unpack(db.packed);
	return wordRows(openChat(await bytesOf(db), { wal: await bytesOf(wal) }));
}

const theirs = (direct, keys) => {
	const set = new Set(keys);
	return direct.filter((r) => set.has(r.key));
};
const find = (groups, id) => groups.find((g) => g.id === id);

const ANSWERS = {
	story: ({ direct }, { keys, now }) => buildStory(direct, keys, { now }),
	quiz: ({ direct }, { keys }) => buildQuiz(direct, keys),
	groups: ({ groups }) => groupList(groups),
	awards: ({ groups }, { group, who, now }) => buildAwards(find(groups, group), new Map(who), { now }),
	groupQuiz: ({ groups }, { group, who }) => buildGroupQuiz(find(groups, group).rows, new Map(who)),
	conversation: ({ direct, groups }, { keys, group }) => (group === undefined ? conversation(theirs(direct, keys)) : conversation(find(groups, group).rows, { group: true })),
	opening: ({ direct, groups }, { keys, group }) =>
		(group === undefined ? theirs(direct, keys) : find(groups, group).rows)
			.filter((r) => r.text)
			.slice(0, 12)
			.map(({ ms, mine, key, text }) => ({ ms, mine, key, text })),
	locate: (all, { messages }) => locate(all, messages),
	pack: ({ direct, groups }, { data, cards }) => pack({ data, direct, groups, cards }),
};

self.onmessage = async ({ data: msg }) => {
	if (msg.type === "demo") rows = Promise.resolve(makeDemo(msg.now)).then((d) => ({ direct: d.rows, groups: d.groups }));
	else if (msg.type === "load") {
		rows = load(msg);
		rows.catch(() => {}); // reported to whoever asks
	} else {
		try {
			self.postMessage({ id: msg.id, result: await ANSWERS[msg.type](await rows, msg) });
		} catch (err) {
			self.postMessage({ id: msg.id, error: isUnreadable(err) ? CHANGED : `Couldn't read the words in your messages (${err?.message || err}).` });
		}
	}
};
