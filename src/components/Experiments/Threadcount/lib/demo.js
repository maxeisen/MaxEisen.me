// Made-up messages, so the page can be tried without a chat.db. Everyone is
// invented and the numbers are 555-01xx, which are reserved for fiction.
// The same `now` always gives the same messages, so the page and the story
// worker can each make their own copy.

import { handleKey } from "./handles.js";

const DAY = 86_400_000;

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

/**
 * @param {number} now  Unix ms: nothing is dated after it
 * @returns {{ data: ReturnType<typeof import("./chatdb.js").readMessages>, rows: object[], cards: { name: string, keys: string[] }[] }}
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
	for (let d = 0; d < 900; d++) {
		if (rand() > 0.3) continue;
		const start = now - d * DAY - Math.floor(rand() * DAY);
		for (let i = 0; i < 6; i++) all.push({ ms: start - i * 90_000, mine: rand() < 0.25, who: -1, key: null, text: null });
	}
	all.sort((a, b) => a.ms - b.ms);

	return {
		data: {
			date: Float64Array.from(all, (m) => m.ms),
			fromMe: Uint8Array.from(all, (m) => (m.mine ? 1 : 0)),
			handle: Int32Array.from(all, (m) => m.who),
			handles: PEOPLE.map((p) => ({ key: handleKey(p.id), ids: [p.id] })),
			reactions: 0,
			inGroups: all.filter((m) => m.who < 0).length,
		},
		rows: all.filter((m) => m.who >= 0).map(({ ms, mine, key, text }, i) => ({ id: i + 1, ms, mine, key, text, media: false })),
		cards: PEOPLE.map((p) => ({ name: p.name, keys: [handleKey(p.id)] })),
	};
}
