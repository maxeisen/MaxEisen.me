// Made-up messages, so the page can be tried without a chat.db. Everyone is
// invented and the numbers are 555-01xx, which are reserved for fiction.
// The same `now` always gives the same messages, so the page and the story
// worker can each make their own copy.

import { handleKey } from "./handles.js";
import { HAHA, LOVE } from "./tapbacks.js";

/** Small seeded generator (mulberry32). */
function random(seed) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const EVERYDAY = [
	"on my way", "sounds good", "haha yes", "did you see this", "running ten minutes late", "what are you up to tonight",
	"can you call me when you get a sec", "that's so funny", "ok perfect", "just got home", "how was your day", "want to grab lunch this week",
	"I'll bring the snacks", "no way", "see you soon", "good luck today", "thinking about dinner already", "this meeting could have been an email",
	"let me check and get back to you", "happy friday", "wait what happened", "love that", "I'm so tired", "are we still on for saturday",
];

// both, me, them: who says which lines. later: only once they know each other.
// chance: how likely a day has a chat; size: messages in one, on average.
const PEOPLE = [
	{
		name: "Maya Okafor", id: "+14165550142", years: 6.4, chance: 0.72, size: 7, mine: 0.47, hour: 21, first: "hi it's Maya from the pottery class! you left your very ugly mug here",
		both: ["soup emergency", "goblin hour?", "it is goblin hour", "the ugly mug lives", "goodnight ❤️", "you're the worst 😂", "hahaha stop", "😂😂"],
		me: ["I made the soup again and it is somehow worse", "I'm outside but I forgot which buzzer is yours", "tell your sister I said the cake was a triumph", "I have named the sourdough and you can't stop me", "do you still have my good umbrella"],
		them: ["how is the ugly mug holding up", "I signed us up for another pottery class, no refunds", "my landlord just complimented my singing, I think as a threat", "I bought a lamp shaped like a goose", "be honest, is this hat a personality"],
		later: ["love you ❤️", "miss you, love you"],
	},
	{
		name: "Dad", id: "+14165550117", years: 8.2, chance: 0.2, size: 3, mine: 0.42, hour: 18, first: "Hello this is your father. I have the texting now",
		both: ["ok 👍", "lol"],
		me: ["dad you don't have to sign your texts", "the wifi password is on the fridge", "yes I checked the tire pressure"],
		them: ["Did you check the tire pressure. Dad", "Call your mother when you get a chance", "I am at the hardware store do you need anything", "What is the wifi password again"],
		later: ["Love you kiddo", "love you too dad"],
	},
	{
		name: "Jordan Reyes", id: "+16475550163", years: 5.1, chance: 0.26, size: 5, mine: 0.55, hour: 12, first: "yo is this the right number for the climbing group",
		both: ["send it", "climbing tonight?", "tacos first 🌮", "lol", "hahaha"],
		me: ["my forearms are gone, tell my family", "I left my chalk bag in your car again", "I'm calling that a send and nobody can stop me"],
		them: ["one more climb then tacos, I promise", "I fell off the easy one, don't tell anyone", "new shoes, same fear of heights"],
		later: [],
	},
	{
		name: "Priya Shah", id: "priya@example.com", years: 3.3, chance: 0.17, size: 5, mine: 0.5, hour: 15, first: "Hey! Priya from work, saving you from the all hands",
		both: ["coffee escape?", "coffee escape in five ☕", "lol", "haha same"],
		me: ["I'm hiding in the stairwell until this ends", "I think my camera was on for all of that"],
		them: ["they said synergy nine times, I counted", "whoever booked a friday four pm owes us lunch"],
		later: [],
	},
];

// Sam only ever writes in the group.
const SAM = { name: "Sam Lindqvist", id: "+16045550171" };
// talks, late: how much of the chat is theirs, by day and after midnight.
// taps: how readily they react. liked, funny: what comes back.
const CREW = [
	{ id: null, talks: 24, late: 10, taps: 0.12, liked: 1, funny: 0.3, lines: ["I can drive but I am choosing the music", "who has the big cooler", "voting closed, it's tacos"] },
	{ id: PEOPLE[0].id, talks: 34, late: 20, taps: 0.16, liked: 1, funny: 0.25, lines: ["ok here is the plan, please read the plan", "nobody read the plan", "saturday, eleven, bring layers", "the goose lamp is coming too"] },
	{ id: PEOPLE[2].id, talks: 22, late: 45, taps: 0.1, liked: 1.9, funny: 0.8, lines: ["I fell in the lake, I'm fine, the phone is fine", "my car is making the noise again", "I told the waiter you too when he said enjoy", "awake. thinking about geese"] },
	{ id: PEOPLE[3].id, talks: 18, late: 6, taps: 0.34, liked: 0.9, funny: 0.3, lines: ["obsessed with this", "yes yes yes", "I will bring the good cheese", "I made a spreadsheet, don't be mad"] },
	{ id: SAM.id, talks: 2, late: 1, taps: 0.04, liked: 1.4, funny: 0.4, lines: ["in", "same", "sorry, just saw this"] },
];

/**
 * @param {number} now  Unix ms: nothing is dated after it
 * @returns {{ data: ReturnType<typeof import("./chatdb.js").readMessages>, rows: object[], groups: object[], cards: { name: string, keys: string[] }[] }}
 */
export function makeDemo(now) {
	const all = [];
	const today = new Date(now);
	PEOPLE.forEach((p, who) => {
		const rand = random(1000 + who);
		const pick = (list) => list[Math.floor(rand() * list.length)];
		const days = Math.round(p.years * 365);
		// One long quiet spell a third of the way in, one intense month later.
		const quiet = Math.round(days * 0.34);
		const quietDays = 19 + who * 11;
		const intense = Math.round(days * 0.62);
		const say = (ms, mine, text) => ms <= now && all.push({ ms, mine, who, key: handleKey(p.id), text });

		const line = (later, mine) => {
			const r = rand();
			if (r < 0.015 && later && p.later.length) return pick(p.later);
			if (r < 0.1) return pick(p.both);
			if (r < 0.16) return pick(mine ? p.me : p.them);
			return pick(EVERYDAY);
		};

		for (let d = 0; d <= days; d++) {
			if (d > quiet && d <= quiet + quietDays) continue;
			const hot = d >= intense && d < intense + 30;
			if (d > 0 && rand() > (hot ? 0.97 : p.chance * (0.75 + 0.35 * Math.sin(d / 210 + who)))) continue;
			const late = rand() < 0.08;
			const hour = late ? Math.floor(rand() * 3) : Math.min(23, Math.max(7, Math.round(p.hour + (rand() + rand() - 1) * 6)));
			let ms = +new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + d, hour, Math.floor(rand() * 50));
			const count = Math.max(2, Math.round(p.size * (0.4 + rand() * 1.4) * (hot ? 2.2 : 1)));
			let mine = rand() < p.mine;
			for (let i = 0; i < count; i++) {
				const opening = d === 0 && i === 0;
				if (opening) mine = false;
				say(ms, mine, opening ? p.first : line(d > days * 0.15, mine));
				if (rand() < 0.75) mine = !mine;
				ms += Math.round((0.3 + rand() * rand() * 14) * (mine ? 2.4 : 1) * 60_000); // you take longer
			}
		}
	});

	// A group chat: counted in the totals, no one person's.
	const rand = random(77);
	const pick = (list) => list[Math.floor(rand() * list.length)];
	const someone = (weight) => {
		let r = rand() * CREW.reduce((sum, c) => sum + c[weight], 0);
		return CREW.find((c) => (r -= c[weight]) < 0) ?? CREW[0];
	};
	const keyOf = (c) => (c.id ? handleKey(c.id) : null);
	const groupDays = 1400;
	for (let d = groupDays; d >= 0; d--) {
		if (d < groupDays && rand() > 0.3) continue;
		const late = rand() < 0.1;
		let ms = +new Date(today.getFullYear(), today.getMonth(), today.getDate() - d, late ? Math.floor(rand() * 3) : 11 + Math.floor(rand() * 11), Math.floor(rand() * 50));
		const count = 4 + Math.floor(rand() * 14);
		for (let i = 0; i < count; i++) {
			const from = d === groupDays && i === 0 ? CREW[1] : someone(late ? "late" : "talks");
			const text = d === groupDays && i === 0 ? "made us a group so we stop losing the plan" : pick(rand() < 0.35 ? from.lines : EVERYDAY);
			const taps = [];
			for (const c of CREW) {
				if (c === from || rand() > c.taps * from.liked) continue;
				taps.push({ mine: !c.id, key: keyOf(c), kind: rand() < from.funny ? HAHA : rand() < 0.6 ? LOVE : pick([1, 1, 4, 5]), emoji: null });
			}
			if (ms <= now) all.push({ ms, mine: !from.id, who: -1, key: keyOf(from), text, taps });
			ms += Math.round((0.2 + rand() * 6) * 60_000);
		}
	}
	const tapping = random(5); // its own dice, so tapbacks don't change the messages
	all.sort((a, b) => a.ms - b.ms);

	return {
		data: {
			date: Float64Array.from(all, (m) => m.ms),
			fromMe: Uint8Array.from(all, (m) => (m.mine ? 1 : 0)),
			handle: Int32Array.from(all, (m) => m.who),
			handles: [...PEOPLE, SAM].map((p) => ({ key: handleKey(p.id), ids: [p.id] })),
			reactions: 0,
			inGroups: all.filter((m) => m.who < 0).length,
		},
		rows: all.flatMap(({ ms, mine, key, text, who }, i) => {
			if (who < 0) return [];
			const row = { id: i + 1, ms, mine, key, text, media: false };
			const r = tapping();
			if (r < 0.09) row.taps = [{ mine: !mine, key: mine ? key : null, kind: r < 0.03 ? HAHA : r < 0.07 ? LOVE : 1, emoji: null }];
			return [row];
		}),
		groups: [
			{
				id: 1,
				name: "Saturday Crew",
				chats: [1],
				members: CREW.filter((c) => c.id).map((c) => handleKey(c.id)),
				rows: all.flatMap(({ ms, mine, key, text, who, taps }, i) => (who < 0 ? [{ id: i + 1, ms, mine, key, text, media: false, ...(taps?.length ? { taps } : {}) }] : [])),
			},
		],
		cards: [...PEOPLE, SAM].map((p) => ({ name: p.name, keys: [handleKey(p.id)] })),
	};
}
