// How "Ask" shows what a query returned. The columns are whatever the SQL
// named them, so this looks at names and values together to tell a list of
// messages from a ranking from a plain table.

import { displayHandle } from "./handles.js";

const FROM_ME = /^(is_)?from_me$/i;
const TEXT = /^((first|last|longest|shortest|latest|sample)_)?(text|message|message_text|body)$/i;
const PERSON = [/^(person|contact_name|contact|name|sender|who)$/i, /^handle$/i]; // best first
const GROUP = /^(group_name|group|group_chat)$/i;
const ID = /^(id|message_id)$/i;
const HIDDEN = /^(id|message_id|chat_id|is_group)$/i;
const STAMP = /^(\d{4})-(\d\d)-(\d\d)(?: (\d\d):(\d\d)(?::\d\d)?)?$/;

/** "2024-03-05 21:14:00" → "Mar 5, 2024, 9:14 PM"; without a time, just the date. Null if it isn't one. */
export function stampText(v) {
	const m = typeof v === "string" ? v.match(STAMP) : null;
	if (!m) return null;
	const [y, mo, d, h, mi] = m.slice(1).map(Number);
	const day = { month: "short", day: "numeric", year: "numeric" };
	if (m[4] === undefined) return new Date(y, mo - 1, d).toLocaleDateString("en-US", day);
	return new Date(y, mo - 1, d, h, mi).toLocaleString("en-US", { ...day, hour: "numeric", minute: "2-digit" });
}

/** "first_sent" → "First sent". */
export function heading(column) {
	if (FROM_ME.test(column)) return "From";
	const words = String(column).replace(/_/g, " ").trim();
	return words ? words[0].toUpperCase() + words.slice(1) : "";
}

const isNumber = (v) => typeof v === "number" || typeof v === "bigint";

/** A cell as text. is_from_me reads as who sent it; dates and numbers as a person would write them. */
export function cellText(v, column = "") {
	if (v === null || v === undefined) return "—";
	if (FROM_ME.test(column) && (v === 0 || v === 1)) return v ? "You" : "Them";
	if (/^hour(_of_day)?$/i.test(column) && /^\d{1,2}$/.test(String(v)) && Number(v) < 24) return `${Number(v) % 12 || 12} ${Number(v) < 12 ? "am" : "pm"}`;
	if (typeof v === "bigint") return v.toLocaleString("en-US");
	if (typeof v === "number") {
		if (Number.isInteger(v)) return /year/i.test(column) || Math.abs(v) < 1000 || (Math.abs(v) < 10_000 && /^(y|when|date)$/i.test(column)) ? String(v) : v.toLocaleString("en-US");
		return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
	}
	if (v instanceof Uint8Array) return `(${v.length} bytes)`;
	if (PERSON.some((re) => re.test(column))) return displayHandle(v);
	return stampText(v) ?? String(v);
}

/**
 * What a result is, ready to draw:
 *   { kind: "empty" }
 *   { kind: "single", text, label, long }                      one value
 *   { kind: "messages", messages: [{ id, mine, who, group, when, text, extras }] }
 *   { kind: "record", fields: [{ label, text }] }               one row of facts
 *   { kind: "ranking", label, unit, rows: [{ label, value, text }] }
 *   { kind: "table", columns: [{ label, numeric }], rows: string[][] }
 *
 * @param {{ columns: string[], rows: any[][] }} result
 */
export function describe(result) {
	const { columns, rows } = result;
	if (!rows.length) return { kind: "empty" };
	const find = (re) => columns.findIndex((c) => re.test(c));
	const table = toTable(result);

	// Messages: words, plus when they were said or by whom.
	const text = columns.findIndex((c, i) => TEXT.test(c) && rows.some((r) => typeof r[i] === "string"));
	const mine = find(FROM_ME);
	const when = columns.findIndex((_, i) => rows.every((r) => r[i] === null || STAMP.test(String(r[i]))) && rows.some((r) => r[i] !== null));
	if (text >= 0 && (mine >= 0 || when >= 0 || columns.length === 1)) {
		const people = PERSON.map(find).filter((i) => i >= 0);
		const group = find(GROUP);
		const id = find(ID);
		const used = new Set([text, mine, when, group, id, ...people]);
		return {
			kind: "messages",
			messages: rows.map((r) => {
				const person = people.map((i) => r[i]).find((v) => v !== null && v !== "");
				return {
					id: id >= 0 && Number.isInteger(r[id]) ? r[id] : null,
					mine: mine >= 0 ? r[mine] === 1 : null,
					who: person === undefined ? null : displayHandle(person),
					group: group >= 0 ? r[group] : null,
					when: when >= 0 ? stampText(r[when]) : null,
					text: r[text] === null ? null : String(r[text]),
					extras: columns.flatMap((c, i) => (used.has(i) || HIDDEN.test(c) || r[i] === null ? [] : [{ label: heading(c), text: cellText(r[i], c) }])),
				};
			}),
		};
	}

	if (rows.length === 1 && columns.length === 1) {
		const shown = cellText(rows[0][0], columns[0]);
		return { kind: "single", text: shown, label: heading(columns[0]), long: shown.length > 40 };
	}
	if (rows.length === 1) return { kind: "record", fields: table.columns.map((c, i) => ({ label: c.label, text: table.rows[0][i] })) };

	// A ranking: something, and how many.
	if (columns.length === 2 && rows.every((r) => isNumber(r[1]) && Number(r[1]) >= 0) && !STAMP.test(String(rows[0][1])) && !FROM_ME.test(columns[1])) {
		return {
			kind: "ranking",
			label: heading(columns[0]),
			unit: heading(columns[1]),
			rows: rows.map((r) => ({ label: cellText(r[0], columns[0]), value: Number(r[1]), text: cellText(r[1], columns[1]) })),
		};
	}
	return table;
}

/** The result as a table, whatever it is: Ask's "Table" view. */
export function toTable({ columns, rows }) {
	return {
		kind: "table",
		columns: columns.map((c, i) => ({ label: heading(c), numeric: !FROM_ME.test(c) && !/^(year|hour)/i.test(c) && rows.some((r) => isNumber(r[i])) && rows.every((r) => r[i] === null || isNumber(r[i])) })),
		rows: rows.map((r) => r.map((v, i) => cellText(v, columns[i]))),
	};
}
