// The catalog behind /experiments. Newest first. Each entry is a small,
// self-contained thing that's interesting to try; `status` says how finished
// it is ("live" works as described; "rough" works, but expect sharp edges).

export const EXPERIMENTS = [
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
