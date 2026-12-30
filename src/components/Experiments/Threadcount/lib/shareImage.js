// Draws one story card as a 1080×1350 picture to share, and the pages of the
// keepsake (keepsake.js) at the same size, or a multiple. It's drawn here
// rather than captured from the page, so it holds only what's passed in:
// message text appears only when `words` is on.

import { toneOf } from "./storyCards.js";

export const WIDTH = 1080;
export const HEIGHT = 1350;
const PAD = 96;
const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
const TEXT = "#f4efe6";
const SOFT = "rgba(244, 239, 230, 0.75)";
const DIM = "rgba(244, 239, 230, 0.2)";

/** Words → lines no wider than maxWidth; the last allowed line ends in "…" if there's more. */
export function wrap(text, measure, maxWidth, maxLines = Infinity) {
	const lines = [];
	let line = "";
	for (let word of String(text).split(/\s+/).filter(Boolean)) {
		const next = line ? `${line} ${word}` : word;
		if (measure(next) <= maxWidth) {
			line = next;
			continue;
		}
		if (line) lines.push(line);
		// One word wider than the line: break it.
		while (measure(word) > maxWidth && [...word].length > 1) {
			const chars = [...word];
			let n = chars.length - 1;
			while (n > 1 && measure(chars.slice(0, n).join("")) > maxWidth) n--;
			lines.push(chars.slice(0, n).join(""));
			word = chars.slice(n).join("");
		}
		line = word;
	}
	if (line) lines.push(line);
	if (lines.length <= maxLines) return lines;
	const cut = lines.slice(0, maxLines);
	let end = cut[maxLines - 1];
	while (end && measure(`${end}…`) > maxWidth) end = [...end].slice(0, -1).join("");
	cut[maxLines - 1] = `${end}…`;
	return cut;
}

/** A blank page, and a way to set lines of text down it. */
function begin(canvas, bg, scale) {
	canvas.width = Math.round(WIDTH * scale);
	canvas.height = Math.round(HEIGHT * scale);
	const ctx = canvas.getContext("2d");
	ctx.scale(scale, scale);
	ctx.fillStyle = bg;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
	ctx.textBaseline = "top";
	const inner = WIDTH - PAD * 2;
	const measure = (t) => ctx.measureText(t).width;
	const lines = (text, { size, weight = 400, colour, y, leading = 1.35, max }) => {
		ctx.font = `${weight} ${size}px ${FONT}`;
		ctx.fillStyle = colour;
		for (const l of wrap(text, measure, inner, max)) {
			ctx.fillText(l, PAD, y);
			y += size * leading;
		}
		return y;
	};
	return { ctx, inner, measure, lines };
}

function drawFooter({ ctx, measure }, [left, right]) {
	ctx.font = `400 32px ${FONT}`;
	ctx.fillStyle = SOFT;
	ctx.textAlign = "right";
	ctx.fillText(right, WIDTH - PAD, HEIGHT - PAD - 34);
	const room = WIDTH - PAD * 2 - measure(right) - 40;
	ctx.textAlign = "left";
	ctx.font = `600 36px ${FONT}`;
	ctx.fillStyle = TEXT;
	ctx.fillText(wrap(left, measure, room, 1)[0] ?? "", PAD, HEIGHT - PAD - 36);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {ReturnType<typeof import("./storyCards.js").storyCards>[number]} card
 * @param {{ words?: boolean, scale?: number, footer?: [string, string] }} [opts]  footer: left and right
 */
export function drawCard(canvas, card, { words = false, scale = 1, footer = ["threadcount", "maxeisen.me/experiments/threadcount"] } = {}) {
	const INK = { ...toneOf(card.id), text: TEXT, soft: SOFT, dim: DIM };
	const page = begin(canvas, INK.bg, scale);
	const { ctx, inner, measure, lines } = page;

	let y = lines(card.kicker, { size: 44, weight: 500, colour: INK.accent, y: PAD, max: 2 }) + 36;

	let size = 150;
	ctx.font = `600 ${size}px ${FONT}`;
	while (size > 84 && measure(card.big) > inner) ctx.font = `600 ${(size -= 6)}px ${FONT}`;
	y = lines(card.big, { size, weight: 600, colour: INK.text, y, leading: 1.1, max: 2 }) + 40;
	y = lines(card.line, { size: 48, colour: INK.text, y, max: 5 }) + 48;

	if (words && card.quote) {
		y = lines(`“${card.quote.text}”`, { size: 48, weight: 500, colour: INK.accent, y, max: 5 });
	}
	if (words && card.chips) {
		for (const chip of card.chips) y = lines(chip, { size: 46, weight: 500, colour: INK.accent, y, max: 1 }) + 6;
	}

	const row = (label, value) => {
		ctx.font = `600 48px ${FONT}`;
		ctx.fillStyle = INK.accent;
		const valueWidth = measure(value);
		ctx.textAlign = "right";
		ctx.fillText(value, WIDTH - PAD, y);
		ctx.textAlign = "left";
		ctx.font = `400 44px ${FONT}`;
		ctx.fillStyle = INK.text;
		ctx.fillText(wrap(label, measure, inner - valueWidth - 40, 1)[0] ?? "", PAD, y + 2);
		y += 72;
	};
	for (const { label, value } of card.list ?? []) row(label, value);
	if (card.versus) {
		const peak = Math.max(...card.versus.map((v) => v.value), 1);
		card.versus.forEach((v, i) => {
			row(v.label, v.text);
			ctx.fillStyle = INK.dim;
			ctx.fillRect(PAD, y, inner, 24);
			ctx.fillStyle = i ? INK.soft : INK.accent;
			ctx.fillRect(PAD, y, (inner * v.value) / peak, 24);
			y += 68;
		});
	}

	if (card.bars) {
		const { values, highlight } = card.bars;
		const base = HEIGHT - PAD - 110;
		const height = Math.min(360, base - y);
		const peak = Math.max(...values, 1);
		const step = inner / values.length;
		const width = Math.max(1, step * 0.72);
		values.forEach((v, i) => {
			const h = v ? Math.max(3, (v / peak) * height) : 0;
			ctx.fillStyle = highlight < 0 || i === highlight ? INK.accent : INK.dim;
			ctx.fillRect(PAD + i * step, base - h, width, h);
		});
	}

	drawFooter(page, footer);
}

/** The keepsake's cover. */
export function drawCover(canvas, { title, dates, count }, { scale = 1 } = {}) {
	const { bg, accent } = toneOf("first");
	const page = begin(canvas, bg, scale);
	const { ctx, inner, measure, lines } = page;
	let size = 150;
	let set;
	do {
		ctx.font = `600 ${size}px ${FONT}`;
		set = wrap(title, measure, inner);
	} while ((set.length > 4 || title.split(/\s+/).some((w) => measure(w) > inner)) && (size -= 8) > 60);
	ctx.fillStyle = accent;
	ctx.fillRect(PAD, PAD, 96, 10);
	let y = lines(title, { size, weight: 600, colour: TEXT, y: 380, leading: 1.08, max: 5 }) + 48;
	y = lines(count, { size: 48, colour: TEXT, y });
	lines(dates, { size: 48, colour: accent, y });
	drawFooter(page, ["threadcount", ""]);
}

/**
 * The first messages, as bubbles: as many as fit.
 * @param {{ date: string, messages: { mine: boolean, who: string | null, text: string }[] }} opening
 */
export function drawOpening(canvas, { date, messages }, { scale = 1, footer }) {
	const { bg, accent } = toneOf("row");
	const page = begin(canvas, bg, scale);
	const { ctx, inner, measure, lines } = page;
	let y = lines("The first messages", { size: 44, weight: 500, colour: accent, y: PAD }) + 8;
	y = lines(date, { size: 40, colour: SOFT, y }) + 32;
	const bottom = HEIGHT - PAD - 90;
	let last = null;
	for (const m of messages) {
		const side = m.mine ? "me" : m.who;
		ctx.font = `400 40px ${FONT}`;
		const set = wrap(m.text, measure, inner * 0.72, 4);
		const label = !m.mine && m.who && side !== last ? 46 : 0;
		const height = set.length * 52 + 40;
		if (y + label + height > bottom) break;
		const width = Math.max(...set.map(measure)) + 64;
		const x = m.mine ? WIDTH - PAD - width : PAD;
		if (label) {
			ctx.font = `500 32px ${FONT}`;
			ctx.fillStyle = SOFT;
			ctx.fillText(wrap(m.who, measure, inner, 1)[0], PAD + 32, y);
			y += label;
		}
		ctx.fillStyle = m.mine ? accent : DIM;
		ctx.beginPath();
		ctx.roundRect(x, y, width, height, 40);
		ctx.fill();
		ctx.font = `400 40px ${FONT}`;
		ctx.fillStyle = m.mine ? bg : TEXT;
		set.forEach((l, i) => ctx.fillText(l, x + 32, y + 24 + i * 52));
		y += height + 16;
		last = side;
	}
	drawFooter(page, footer);
}
