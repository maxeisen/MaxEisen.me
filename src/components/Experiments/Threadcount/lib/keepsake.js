// The keepsake: a story as a small book, saved as a PDF. A cover, the first
// messages, then the story's cards, a page each. The pages are drawn by
// shareImage.js, like the pictures, so they too hold only what's passed in.

import { drawCard, drawCover, drawOpening, WIDTH, HEIGHT } from "./shareImage.js";
import { makePdf } from "./pdf.js";

/** 6 × 7.5 inches, at 300 dots to the inch. */
const PAPER = { width: 432, height: 540 };
const SCALE = 1800 / WIDTH;
const DATED = new Set(["today"]); // cards about the day you look, not the story

/**
 * @param {{ title: string, dates: string, count: string, cards: object[], opening?: { date: string, messages: object[] } | null, words?: boolean }} book
 * @returns {((canvas: HTMLCanvasElement, scale?: number) => void)[]}  draws each page
 */
export function keepsakePages({ title, dates, count, cards, opening = null, words = false }) {
	const story = cards.filter((c) => !DATED.has(c.id) && (words || !c.chips)); // chips are all words: without them the page says nothing
	const inside = story.map((card) => (canvas, opts) => drawCard(canvas, card, { words, ...opts }));
	if (words && opening?.messages.length) inside.splice(1, 0, (canvas, opts) => drawOpening(canvas, opening, opts));
	return [
		(canvas, scale = 1) => drawCover(canvas, { title, dates, count }, { scale }),
		...inside.map((draw, i) => (canvas, scale = 1) => draw(canvas, { scale, footer: [title, String(i + 2)] })),
	];
}

/** Draws every page and binds them. onPage(n) as each is done. */
export async function bind(pages, title, onPage = () => {}) {
	await document.fonts.ready;
	const canvas = document.createElement("canvas"); // one, reused: each is 16 MB
	const done = [];
	for (const draw of pages) {
		draw(canvas, SCALE);
		const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
		if (!blob) throw new Error("This browser couldn't draw the pages.");
		done.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: Math.round(WIDTH * SCALE), height: Math.round(HEIGHT * SCALE) });
		onPage(done.length);
	}
	canvas.width = canvas.height = 0;
	return new Blob([makePdf(done, { ...PAPER, title })], { type: "application/pdf" });
}
