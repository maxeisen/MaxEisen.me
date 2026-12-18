// The catalog behind /experiments. Newest first. Each entry is a small,
// self-contained thing that's interesting to try; `status` says how finished
// it is ("live" works as described; "rough" works, but expect sharp edges).

export const EXPERIMENTS = [
	{
		slug: "threadcount",
		href: "/experiments/threadcount",
		title: "threadcount",
		date: "2026-12-17",
		status: "rough",
		summary:
			"Your iMessage history in numbers: totals, years, streaks, reply times and the road to your next milestone. Drop in the Messages database from your Mac; it never leaves the browser.",
		tags: ["iMessage", "SQLite", "local-only"],
	},
	{
		slug: "lipray",
		href: "/experiments/lipray",
		title: "lipray",
		date: "2026-12-15",
		status: "rough",
		summary:
			"Talk to your webcam with the sound off, face on or from the side. GPT-6.3 Astra reads your lips from the silent video.",
		tags: ["GPT-6.3 Astra", "video", "lip reading"],
	},
	{
		slug: "xrayder",
		href: "/experiments/xrayder",
		title: "xrayder",
		date: "2026-12-15",
		status: "rough",
		summary:
			"Type on your phone at an angle the webcam can't see the screen from. GPT-6.3 Astra watches your thumbs and works out which keys you pressed.",
		tags: ["GPT-6.3 Astra", "video", "side channel"],
	},
];
