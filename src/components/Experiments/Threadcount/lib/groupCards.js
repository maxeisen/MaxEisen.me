// A group's awards (group.js) → cards, in the shape storyCards() makes. As
// there, message text goes only in `quote`, and names come only from
// `nameOf`, so a picture can be made without either.

import { plural, span } from "./storyCards.js";
import * as fmt from "./format.js";

const TOP = 4; // rows in a figure

/**
 * @param {ReturnType<typeof import("./group.js").buildAwards>} s
 * @param {{ nameOf: (person: number) => string, group?: string | null, now?: number }} opts
 */
export function groupCards(s, { nameOf, group = null, now = Date.now() }) {
	const cards = [];
	const versus = (list) => list.slice(0, TOP).map(([p, n]) => ({ label: nameOf(p), value: n, text: fmt.int(n) }));
	// Figures treat values under 1 as next to nothing, so rates go in as per mille.
	const rates = (list) => list.slice(0, TOP).map((x) => ({ label: nameOf(x.who), value: x.rate * 1000, text: fmt.pct(x.rate, 1) }));
	const crowd = s.total >= 30 && s.people >= 3;

	cards.push({
		id: "began",
		kicker: "How it began",
		big: fmt.date(s.first.ms),
		line: `${nameOf(s.first.who)} sent the first message, ${span(now - s.first.ms)} ago.`,
		messageId: s.first.id,
		quote: s.first.text ? { mine: s.first.who === -1, text: s.first.text } : undefined,
		sent: s.first.files && { mine: s.first.who === -1, files: s.first.files },
	});
	if (s.months.length >= 3) {
		cards.push({
			id: "peak",
			kicker: "Peak group chat",
			big: s.busiest.date.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
			line: `${plural(s.busiest.count, "message")} in a month. The biggest day was ${fmt.date(s.biggestDay.ms)}, with ${fmt.int(s.biggestDay.count)}.`,
			messageId: s.biggestDay.id,
			see: "See the biggest day",
			bars: { values: s.months, highlight: s.busiest.index },
		});
	}
	if (crowd) {
		const [who, n] = s.sent[0];
		cards.push({ id: "main", kicker: "The Main Character", big: nameOf(who), line: `Sent ${fmt.pct(n, s.total)} of everything ever said here.`, versus: versus(s.sent) });
	}
	if (crowd && s.starts[0]?.[1] >= 3) {
		cards.push({ id: "starter", kicker: "The Instigator", big: nameOf(s.starts[0][0]), line: `Started ${plural(s.starts[0][1], "conversation")} after things had gone quiet.`, versus: versus(s.starts) });
	}
	if (crowd && s.kills[0]?.count >= 3) {
		const k = s.kills[0];
		cards.push({ id: "killer", kicker: "The Conversation Killer", big: nameOf(k.who), line: `Had the last word ${plural(k.count, "time")}. This is how often each person's messages end the chat.`, versus: rates(s.kills) });
	}
	if (crowd && s.late[0]?.count >= 5) {
		const l = s.late[0];
		cards.push({ id: "late", kicker: "The 2am Texter", big: nameOf(l.who), line: `${fmt.pct(l.rate, 1)} of their messages came between midnight and 5 am.`.replace("their", l.who === -1 ? "your" : "their"), versus: rates(s.late) });
	}
	if (crowd && s.laughs[0]?.[1] >= 3) {
		cards.push({ id: "comedian", kicker: "The Comedian", big: nameOf(s.laughs[0][0]), line: `Got ${plural(s.laughs[0][1], "Haha tapback")} 😂`, versus: versus(s.laughs) });
	}
	if (crowd && s.loves[0]?.[1] >= 3) {
		cards.push({ id: "loved", kicker: "The Sweetheart", big: nameOf(s.loves[0][0]), line: `Got ${plural(s.loves[0][1], "heart")} ❤️`, versus: versus(s.loves) });
	}
	if (crowd && s.gave[0]?.[1] >= 5) {
		cards.push({ id: "hype", kicker: "The Hype Person", big: nameOf(s.gave[0][0]), line: `Gave out ${plural(s.gave[0][1], "tapback")}, more than anyone.`, versus: versus(s.gave) });
	}
	if (crowd && s.fan?.count >= 5) {
		cards.push({ id: "fan", kicker: "The Fan Club", big: nameOf(s.fan.from), line: `Reacted to ${nameOf(s.fan.to).replace(/^You$/, "you")} ${plural(s.fan.count, "time")}. No one reacts to anyone more.` });
	}
	if (s.hit?.count >= 3) {
		cards.push({
			id: "hit",
			kicker: "The Greatest Hit",
			big: plural(s.hit.count, "tapback"),
			line: `${nameOf(s.hit.who)} sent it on ${fmt.date(s.hit.ms)}. No message here got more.`,
			messageId: s.hit.id,
			quote: s.hit.text ? { mine: s.hit.who === -1, text: s.hit.text } : undefined,
			sent: s.hit.files && { mine: s.hit.who === -1, files: s.hit.files },
		});
	}
	if (crowd && s.quietest.count < s.total / s.people / 3) {
		cards.push({ id: "lurker", kicker: "The Lurker", big: nameOf(s.quietest.who), line: `${s.quietest.count ? plural(s.quietest.count, "message") : "Not one message"} in all this time. Watching, presumably.` });
	}
	cards.push({
		id: "all",
		kicker: group ?? "The group chat",
		big: plural(s.total, "message"),
		line: `${s.people} people, ${plural(s.taps, "tapback")}, over ${span(s.last - s.first.ms)}.`,
		bars: s.months.length >= 3 ? { values: s.months, highlight: -1 } : undefined,
	});
	return cards;
}
