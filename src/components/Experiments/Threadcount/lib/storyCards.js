// A story (story.js) → the cards that tell it. The same function words the
// cards on the page and the images people share, so the two can't drift:
// without a name it says "They", and `quote` and `chips`, the only parts
// that repeat anything from a message, are kept apart so an image can leave
// them out.
//
// A card has one figure at most: `bars` (a small chart), `versus` (you
// against them) or `list` (labelled values). `tone` is its colour, in the
// player and in the picture.

import * as fmt from "./format.js";

export const plural = (n, one, many = `${one}s`) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const INK = { bg: "#15130f", accent: "#a9bf8c" };
const FOREST = { bg: "#1f3324", accent: "#b9d99a" };
const PLUM = { bg: "#35203a", accent: "#e3b4e0" };
const RUST = { bg: "#4a2218", accent: "#f3b08a" };
const NAVY = { bg: "#1b2745", accent: "#a9bdf2" };
const OCHRE = { bg: "#3d2f10", accent: "#edc867" };
const TONES = {
	first: FOREST, chapters: NAVY, busiest: RUST, balance: PLUM, reply: OCHRE, laughs: RUST, row: NAVY, hours: INK,
	words: FOREST, silence: NAVY, streak: OCHRE, love: PLUM, today: FOREST, type: RUST, total: INK, quiz: PLUM,
	// groupCards.js
	began: FOREST, peak: RUST, main: NAVY, starter: OCHRE, killer: INK, late: PLUM, comedian: RUST, loved: PLUM,
	hype: OCHRE, fan: FOREST, hit: NAVY, lurker: INK, all: INK,
};
export const toneOf = (id) => TONES[id] ?? INK;

const YEAR_MS = 365.25 * 86_400_000;

/** "7 years", "4 months", "12 days". */
export function span(ms) {
	if (ms >= YEAR_MS) return plural(Math.floor(ms / YEAR_MS), "year");
	if (ms >= YEAR_MS / 12) return plural(Math.floor(ms / (YEAR_MS / 12)), "month");
	return plural(Math.max(1, Math.floor(ms / 86_400_000)), "day");
}

/**
 * What kind of pair you are: the trait furthest past its threshold, or
 * steady if none passes. `line` says which number decided it.
 */
export function duoType(s) {
	const { mine, theirs } = s.reply;
	const slower = mine.count >= 10 && theirs.count >= 10 ? Math.max(mine.median, theirs.median, 1000) : Infinity;
	const lead = Math.max(s.sent, s.received) / s.total;
	const laughs = s.laughs.mine + s.laughs.theirs;
	const types = [
		{ score: s.lateNight / s.total / 0.1, big: "The Night Owls", line: `${fmt.pct(s.lateNight, s.total)} of your messages came between midnight and 5 am.` },
		{ score: s.streak.days / 60, big: "The Every-Dayers", line: `You once went ${plural(s.streak.days, "day")} without either of you missing one.` },
		{ score: (3 * 60_000) / slower, big: "The Ping-Pong Pair", line: `Half the time, you both answer within ${fmt.duration(slower)}.` },
		{ score: (s.silence?.days ?? 0) / 90, big: "The Boomerangs", line: `Even after ${plural(s.silence?.days ?? 0, "day")} of quiet, you came back.` },
		{ score: lead / 0.65, big: "The Talker and the Listener", line: `One of you sent ${Math.round(lead * 100)}% of the messages.` },
		{ score: laughs / s.total / 0.06, big: "The Comedy Duo", line: `You've made each other laugh ${plural(laughs, "time")}.` },
	];
	const best = types.reduce((a, b) => (b.score > a.score ? b : a));
	return best.score >= 1 ? best : { big: "The Steady Ones", line: "No extremes, no drama. You just keep talking." };
}

/** The years worth naming: the first, the biggest, the quietest and the latest. */
export function chapters(years) {
	const middle = years.slice(1, -1); // whole years only
	const last = years[years.length - 1];
	const biggest = years.reduce((a, b) => (b.count > a.count ? b : a));
	const titles = new Map([[years[0].year, "The beginning"]]);
	const name = (y, title) => y && !titles.has(y.year) && titles.set(y.year, title);
	name(biggest, "The big one");
	name(middle.length > 1 ? middle.reduce((a, b) => (b.count < a.count ? b : a)) : null, "The quiet one");
	name(last, "The latest");
	return years.filter((y) => titles.has(y.year)).map((y) => ({ label: `${y.year} · ${titles.get(y.year)}`, value: fmt.int(y.count) }));
}

/** The picture of a quiz score. */
export const quizCard = (score, rounds) => ({ id: "quiz", kicker: "Who said it?", big: `${score} out of ${rounds}`, line: "That's how well I know our messages." });

/**
 * @param {NonNullable<ReturnType<typeof import("./story.js").buildStory>>} s
 * @param {{ name?: string | null, now?: number }} [opts]
 * @returns {{ id: string, kicker: string, big: string, line: string,
 *   quote?: { mine: boolean, text: string }, sent?: { mine: boolean, files: object[] }, chips?: string[], bars?: { values: number[], highlight: number },
 *   messageId?: number, see?: string, versus?: { label: string, value: number, text: string }[], list?: { label: string, value: string }[] }[]}
 */
export function storyCards(s, { name = null, now = Date.now() } = {}) {
	// messageId: the message a card is about, to open the conversation at.
	// For a day or a streak that's its first, and `see` names the link.
	const They = name || "They";
	const cards = [];
	const versus = (mine, theirs) => [
		{ label: "You", value: mine, text: fmt.int(mine) },
		{ label: They, value: theirs, text: fmt.int(theirs) },
	];

	cards.push({
		id: "first",
		kicker: "Where it started",
		big: fmt.date(s.first.ms),
		line: `${s.first.mine ? "You" : They} sent the first message, ${span(now - s.first.ms)} ago.`,
		messageId: s.first.id,
		quote: s.first.text ? { mine: s.first.mine, text: s.first.text } : undefined,
		sent: s.first.files && { mine: s.first.mine, files: s.first.files },
	});

	if (s.years.length >= 3) {
		cards.push({ id: "chapters", kicker: "Your chapters", big: `${s.years.length} calendar years`, line: "Every long thread has its eras.", list: chapters(s.years) });
	}

	if (s.total >= 20) {
		const mine = Math.round((s.sent / s.total) * 100);
		const starts = s.starts.mine + s.starts.theirs;
		const starter = s.starts.mine === s.starts.theirs ? null : s.starts.mine > s.starts.theirs ? "You" : They;
		const share = Math.round((Math.max(s.starts.mine, s.starts.theirs) / starts) * 100);
		cards.push({
			id: "balance",
			kicker: "Who does the talking",
			big: `${mine}% you`,
			line: `You sent ${fmt.int(s.sent)} and got ${fmt.int(s.received)} back. ${starter ? `${starter} started ${share}% of the conversations.` : "You each started half of the conversations."}`,
			versus: versus(s.sent, s.received),
		});
	}

	if (s.months.length >= 3) {
		cards.push({
			id: "busiest",
			kicker: "The month you couldn't stop",
			big: s.busiest.date.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
			line: `${plural(s.busiest.count, "message")}, more than any other month. Your biggest day was ${fmt.date(s.biggestDay.ms)}, with ${fmt.int(s.biggestDay.count)}.`,
			messageId: s.biggestDay.id,
			see: "See the biggest day",
			bars: { values: s.months, highlight: s.busiest.index },
		});
	}

	const { mine: me, theirs: them } = s.reply;
	if (me.count >= 10 && them.count >= 10) {
		const even = fmt.duration(me.median) === fmt.duration(them.median);
		cards.push({
			id: "reply",
			kicker: "Who replies faster",
			big: even ? "Dead even" : me.median < them.median ? "You do" : name ? `${name} does` : "They do",
			line: "Median reply time: half of all replies came faster than this.",
			list: [{ label: "You", value: fmt.duration(me.median) }, { label: They, value: fmt.duration(them.median) }],
		});
	}

	if (s.laughs.mine + s.laughs.theirs >= 10) {
		const { mine, theirs } = s.laughs;
		cards.push({
			id: "laughs",
			kicker: "Who's funnier",
			big: mine === theirs ? "It's a tie" : mine > theirs ? "You are" : name ? `${name} is` : "They are",
			line: "Going by every Haha tapback, and every haha, lol and 😂 right after a message.",
			versus: versus(mine, theirs),
		});
	}

	if (s.inARow.count >= 5) {
		cards.push({
			id: "row",
			kicker: "Most messages in a row",
			big: fmt.int(s.inARow.count),
			line: `${s.inARow.mine ? "You" : They} sent them on ${fmt.date(s.inARow.ms)}, without a word back in between.`,
			messageId: s.inARow.id,
		});
	}

	if (s.silence && s.silence.days >= 2) {
		cards.push({
			id: "silence",
			kicker: "The longest silence",
			big: plural(s.silence.days, "day"),
			line: `${fmt.dateRange(s.silence.start, s.silence.end)}. ${s.silence.brokenByMe ? "You" : They} broke it.`,
			messageId: s.silence.id,
		});
	}

	if (s.total >= 20) {
		cards.push({
			id: "hours",
			kicker: "Your hour",
			big: hourLabel(s.peakHour),
			line: `That's when the two of you text most. ${s.lateNight ? `${plural(s.lateNight, "message")} came between midnight and 5 am.` : "Never once between midnight and 5 am."}`,
			bars: { values: s.hours, highlight: s.peakHour },
		});
	}

	if (s.words.length) {
		cards.push({
			id: "words",
			kicker: "Your dialect",
			big: "Spoken here",
			line: "What you two say to each other far more than in your other one-on-one chats.",
			chips: s.words.map((w) => `${w.phrase} ×${fmt.int(w.count)}`),
		});
	}

	if (s.streak.days >= 3) {
		cards.push({
			id: "streak",
			kicker: "The longest streak",
			big: plural(s.streak.days, "day"),
			line: `You both wrote every single day, ${fmt.dateRange(s.streak.start, s.streak.end)}.`,
			messageId: s.streak.id,
			see: "See where it began",
		});
	}

	if (s.love.first) {
		cards.push({
			id: "love",
			kicker: "The first “love you”",
			big: fmt.date(s.love.first.ms),
			line: `${s.love.first.mine ? "You" : They} said it first. ${s.love.count > 1 ? `It's in ${fmt.int(s.love.count)} messages by now.` : "It's been said once."}`,
			messageId: s.love.first.id,
		});
	}

	if (s.onThisDay) {
		cards.push({
			id: "today",
			kicker: "On this day",
			big: String(s.onThisDay.year),
			line: `You two sent ${plural(s.onThisDay.count, "message")} on this date.`,
			messageId: s.onThisDay.id,
			see: "See that day",
			quote: s.onThisDay.sample ?? undefined,
		});
	}

	if (s.total >= 50) {
		const { big, line } = duoType(s);
		cards.push({ id: "type", kicker: "What you two are", big, line });
	}

	cards.push({
		id: "total",
		kicker: name ? `You and ${name}` : "The two of you",
		big: plural(s.total, "message"),
		line: `Over ${span(s.last - s.first.ms)}.${s.emoji.length ? ` Top emoji between you: ${s.emoji.map((e) => e.emoji).join(" ")}` : ""}`,
		bars: s.months.length >= 3 ? { values: s.months, highlight: -1 } : undefined,
	});
	const order = Object.keys(TONES);
	return cards.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
