// One whole conversation, with a person or a group, and the sums the reader
// (Conversation.svelte) needs to show any stretch of it. Only a window of
// messages is ever on the page: a long thread has hundreds of thousands.

const CLUSTER_MS = 5 * 60_000; // messages this close, from one sender, sit together

/**
 * Columns rather than objects: far quicker to post from the worker.
 *
 * @param {import("./chatdb.js").WordRow[]} ours
 * @param {{ group?: boolean }} [opts]
 * @returns {{ ids: number[], ms: Float64Array, mine: Uint8Array, media: Uint8Array, texts: (string | null)[],
 *   from: (string | null)[] | null, taps: Map<number, object[]>, files: Map<number, object[]> }}  oldest first
 *   from: who sent each, in a group; taps and files: by index, only where there are any
 */
export function conversation(ours, { group = false } = {}) {
	return {
		ids: ours.map((r) => r.id),
		ms: Float64Array.from(ours, (r) => r.ms),
		mine: Uint8Array.from(ours, (r) => (r.mine ? 1 : 0)),
		media: Uint8Array.from(ours, (r) => (r.media ? 1 : 0)),
		texts: ours.map((r) => r.text),
		from: group ? ours.map((r) => r.key) : null,
		taps: new Map(ours.flatMap((r, i) => (r.taps?.length ? [[i, r.taps]] : []))),
		files: new Map(ours.flatMap((r, i) => (r.files ? [[i, r.files]] : []))),
	};
}

/**
 * Which conversation each message is in: [id, { key }] with a person,
 * [id, { group }] in a group, plus its taps and files if it has any. Ids come from a query the user can edit, so one
 * counts only if its text matches.
 */
export function locate({ direct, groups }, messages) {
	const wanted = new Map(messages.map((m) => [m.id, m.text ?? null]));
	const found = [];
	const is = (r) => wanted.has(r.id) && wanted.get(r.id) === r.text;
	const add = (r, place) => found.push([r.id, { ...place, ...(r.taps && { taps: r.taps }), ...(r.files && { files: r.files }) }]);
	for (const r of direct) if (is(r)) add(r, { key: r.key });
	for (const g of groups) for (const r of g.rows) if (is(r)) add(r, { group: g.id });
	return found;
}

/** Messages [from, to) as things to draw: a heading when the day changes, and where clusters start and end. */
export function stretch(talk, from, to) {
	const out = [];
	const dayOf = (i) => new Date(talk.ms[i]).toDateString();
	const joins = (a, b) => talk.mine[a] === talk.mine[b] && talk.from?.[a] === talk.from?.[b] && talk.ms[b] - talk.ms[a] < CLUSTER_MS && dayOf(a) === dayOf(b);
	for (let i = from; i < to; i++) {
		const newDay = i === 0 || dayOf(i - 1) !== dayOf(i);
		out.push({
			i,
			ms: talk.ms[i],
			mine: talk.mine[i] === 1,
			media: talk.media[i] === 1,
			text: talk.texts[i],
			from: talk.from?.[i] ?? null,
			taps: talk.taps.get(i) ?? null,
			files: talk.files.get(i) ?? null,
			newDay,
			startsCluster: i === 0 || !joins(i - 1, i),
			endsCluster: i === talk.ms.length - 1 || !joins(i, i + 1),
		});
	}
	return out;
}

/** Every month with messages: { key: "2024-03", year, month, index of its first message }. */
export function monthStarts(ms) {
	const out = [];
	for (let i = 0; i < ms.length; i++) {
		const d = new Date(ms[i]);
		const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
		if (out[out.length - 1]?.key !== key) out.push({ key, year: d.getFullYear(), month: d.getMonth(), index: i });
	}
	return out;
}

/** What's typed in the search box as a regular expression, or null if it's empty. Curly and straight apostrophes match each other. */
export function finder(query) {
	const q = String(query ?? "").trim();
	if (!q) return null;
	const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]").replace(/\s+/g, "\\s+");
	return new RegExp(escaped, "giu");
}

/** Indexes of the messages a search matches, oldest first. */
export function search(texts, query) {
	const re = finder(query);
	const out = [];
	if (!re) return out;
	texts.forEach((t, i) => {
		re.lastIndex = 0;
		if (t && re.test(t)) out.push(i);
	});
	return out;
}

/** Text cut where a search matches: [{ text, hit }]. */
export function highlight(text, query) {
	const re = finder(query);
	if (!re) return [{ text, hit: false }];
	const out = [];
	let at = 0;
	for (const m of text.matchAll(re)) {
		if (m.index > at) out.push({ text: text.slice(at, m.index), hit: false });
		out.push({ text: m[0], hit: true });
		at = m.index + m[0].length;
	}
	if (at < text.length) out.push({ text: text.slice(at), hit: false });
	return out;
}
