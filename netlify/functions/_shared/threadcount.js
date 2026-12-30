// threadcount's "ask in English": the tables the model writes SQL against,
// what it's told, and how its reply is read. Shared by the function (which
// sends the question to OpenAI) and the page (which builds these tables from
// chat.db in the browser and runs the SQL there), so both describe the same
// database.
//
// Only the question and this schema go to OpenAI. The messages never do: the
// SQL comes back and runs in the browser tab that holds them.

// Comments stay in the SQL: SQLite ignores them, and the model reads them.
export const SCHEMA = `CREATE TABLE messages (
  id INTEGER PRIMARY KEY,
  sent_at TEXT NOT NULL,           -- local time it was sent, 'YYYY-MM-DD HH:MM:SS'
  is_from_me INTEGER NOT NULL,     -- 1: the user sent it; 0: the user received it
  text TEXT,                       -- what it said; NULL when it was only an attachment
  has_attachment INTEGER NOT NULL, -- 1 if it carried a photo, video or file
  handle TEXT,                     -- the other person's phone number or email, as Messages stores it ('+16045550123', 'sam@example.com').
                                   -- In a one-on-one chat: the other person, whichever way the message went.
                                   -- In a group chat: the sender of a received message; NULL on the user's own messages.
  contact_name TEXT,               -- that person's name in the user's contacts, or NULL if unknown
  chat_id INTEGER NOT NULL,        -- the conversation it's in
  is_group INTEGER NOT NULL,       -- 1 in a group chat, 0 one-on-one
  group_name TEXT,                 -- the group chat's name, or who's in it if it has none ('Maya, Jordan + 2'); NULL one-on-one
  service TEXT                     -- 'iMessage', 'SMS' or 'RCS'
);
CREATE TABLE chat_members (        -- everyone in each conversation except the user
  chat_id INTEGER NOT NULL,
  handle TEXT NOT NULL,
  contact_name TEXT
);
CREATE TABLE tapbacks (            -- reactions to messages, as they stand now
  message_id INTEGER NOT NULL,     -- messages.id of the message reacted to
  is_from_me INTEGER NOT NULL,     -- 1: the user reacted
  handle TEXT,                     -- who reacted; NULL when it's the user
  contact_name TEXT,
  reaction TEXT NOT NULL           -- 'love', 'like', 'dislike', 'laugh' (Haha), 'emphasize', 'question', 'sticker', or an emoji
);`;

// SQL functions the page registers. Described to the model; implemented in
// src/components/Experiments/Threadcount/lib/queryDb.js.
export const FUNCTIONS = `same_person(handle, 'any spelling of a phone number or email') → 1 if they're the same person's number or address, else 0. Phone formats don't matter: '604-313-4788', '(604) 313 4788' and '+16043134788' all match.
selected_person(handle) → 1 if the handle belongs to the person the user has picked on the page ("this person", "them", "this number"), else 0.
selected_group(chat_id) → 1 if the conversation is the group chat the user has picked on the page ("this group", "this chat", "the group"), else 0.
count_word(text, 'word or phrase') → how many times it appears in text as a whole word, ignoring case.`;

export const INSTRUCTIONS = `You turn questions about someone's own iMessage history into one SQLite query. The user runs it themselves, on their own messages, in their browser.

The database:
${SCHEMA}

Extra functions you can use:
${FUNCTIONS}

Rules:
- Write exactly one read-only statement: SELECT, or WITH … SELECT. No semicolons between statements, no PRAGMA, no writes.
- "I", "me", "my" is the user. "Sent" or "said" by the user means is_from_me = 1; "received" or what someone else said means is_from_me = 0.
- A person named by number or email: same_person(handle, '…'). A person named by name: contact_name LIKE '%name%'. "This person", "them" or "this number": selected_person(handle).
- "This group", "this chat" or "the group": selected_group(chat_id). A group named by name: group_name LIKE '%name%'. A group described by who's in it: is_group = 1 AND chat_id IN (SELECT chat_id FROM chat_members WHERE …), once for each person.
- "Messages with" someone means their one-on-one chat (is_group = 0), both directions, unless the question mentions groups.
- "How many times have I said X": SUM(count_word(text, 'X')). "How many messages mention X": COUNT(*) with text LIKE '%X%'.
- In group chats a user's own message has a NULL handle, so to compare everyone use CASE WHEN is_from_me = 1 THEN 'You' ELSE COALESCE(contact_name, handle) END AS person. Reactions, tapbacks, hearts, Hahas: the tapbacks table; who received one is whoever sent messages.id = message_id.
- Dates: sent_at is local time, so use date(sent_at), strftime('%Y', sent_at), strftime('%H', sent_at) and so on. "Today" is given with the question.
- Name columns plainly with AS ("messages", "first_sent", "person"). The page lays results out by their column names, so keep to these:
  - Messages: id, sent_at, is_from_me, COALESCE(contact_name, handle) AS person, group_name, text, in that order, then anything else the question needs. Always the whole text, never shortened. If the answer is, or comes from, one particular message (the first time something was said, the longest one), return that message this way, not just its date or length, so the page can open it in its conversation.
  - A ranking or a count per something: exactly two columns, the label then the number. For a person, the label is COALESCE(contact_name, handle) AS person.
  - A single answer: one row, one column.
- Lists: ORDER BY something meaningful and LIMIT 50 unless the question asks for more.
- If the question can't be answered from this database, return an empty sql and say why in the explanation.

Reply with the SQL and a one-sentence explanation of what the result shows, written for the user ("Your first message with 604-313-4788, either way.").`;

/** The JSON the model must reply with. */
export const REPLY_FORMAT = {
	type: "json_schema",
	name: "threadcount_query",
	strict: true,
	schema: {
		type: "object",
		additionalProperties: false,
		required: ["sql", "explanation"],
		properties: {
			sql: { type: "string", description: "One SQLite SELECT statement, or an empty string if it can't be answered." },
			explanation: { type: "string", description: "One sentence on what the result shows, or why there's no query." },
		},
	},
};

export const MAX_QUESTION = 400;
const MAX_RETRY_TEXT = 4000;

/**
 * The user message: the question, today's date, and, on a retry, the SQL
 * that failed and SQLite's error.
 *
 * @param {{ question: string, today?: string, hasSelected?: boolean, hasGroup?: boolean, retry?: { sql: string, error: string } | null }} q
 */
export function questionPrompt({ question, today = "", hasSelected = false, hasGroup = false, retry = null }) {
	const lines = [`Question: ${question}`];
	if (/^\d{4}-\d{2}-\d{2}$/.test(today)) lines.push(`Today: ${today}`);
	lines.push(hasSelected ? "A person is picked on the page, so selected_person() works." : "No one is picked on the page: selected_person() matches nothing.");
	lines.push(hasGroup ? "A group chat is picked on the page, so selected_group() works." : "No group chat is picked on the page: selected_group() matches nothing.");
	if (retry?.sql) {
		lines.push(
			"",
			"Your last query for this question failed. Fix it.",
			`SQL: ${String(retry.sql).slice(0, MAX_RETRY_TEXT)}`,
			`Error: ${String(retry.error || "").slice(0, 500)}`,
		);
	}
	return lines.join("\n");
}

/** The model's reply → { sql, explanation }. Throws if it isn't the JSON asked for. */
export function parseReply(text) {
	const data = JSON.parse(text);
	if (typeof data?.sql !== "string" || typeof data?.explanation !== "string") throw new Error("reply is missing sql or explanation");
	return { sql: data.sql.trim(), explanation: data.explanation.trim() };
}
