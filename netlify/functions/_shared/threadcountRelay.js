// Where messages wait on their way from an iPhone to threadcount's page.
//
// iOS lets a Shortcut read Messages, but Safari won't let a page take them
// from it directly, so for people who choose this, they pass through here. A
// session is made by the page; its token goes to the Shortcut, and is all
// either side has to show. It's never stored: sessions are filed under its
// hash, and what waits is encrypted with a key made from it, so what's in
// Blobs can't be read without the phone or the page it's for.
//
// This side also steers. The Shortcuts action that finds messages can only
// filter by date, stops at about 500, and can end the whole run if it takes
// too long. So the phone asks for one stretch of time after another, newest
// first, each sized by how full the last one was.

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

const HOUR = 3600e3;
const DAY = 24 * HOUR;
/** Nothing waits longer than this after the phone or the page was last here… */
export const IDLE_MS = HOUR;
/** …or than this at all. */
export const MAX_AGE_MS = DAY;

/** A result this close to the action's limit may be missing some. */
export const FULL = 450;
/** Messages to aim for in one stretch: reading each one takes the phone a while. */
const AIM = 150;
const MAX_STEP = 366 * DAY;
const MIN_STEP = 1000;
export const MAX_BATCHES = 4000;
/** The first iPhone went on sale. */
export const EARLIEST = Date.UTC(2007, 5, 29);

export const newToken = () => randomBytes(32).toString("base64url");
export const isToken = (t) => typeof t === "string" && /^[\w-]{43}$/.test(t);
export const sessionId = (token) => createHash("sha256").update(token).digest("hex");
export const metaKey = (id) => `${id}/meta`;
export const batchKey = (id, n) => `${id}/batch/${n}`;

const keyFrom = (token) => Buffer.from(hkdfSync("sha256", token, "", "threadcount relay", 32));

export function seal(token, text) {
	const iv = randomBytes(12);
	const c = createCipheriv("aes-256-gcm", keyFrom(token), iv);
	return Buffer.concat([iv, c.update(text, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
}
export function unseal(token, sealed) {
	const b = Buffer.from(sealed, "base64");
	const d = createDecipheriv("aes-256-gcm", keyFrom(token), b.subarray(0, 12));
	d.setAuthTag(b.subarray(-16));
	return d.update(b.subarray(12, -16), undefined, "utf8") + d.final("utf8");
}

/** Whole seconds: Shortcuts can misread a date with a fraction. */
const iso = (ms) => `${new Date(ms).toISOString().slice(0, 19)}Z`;
const wholeSecond = (ms) => Math.floor(ms / 1000) * 1000;

/**
 * @param {{ since: number, now: number }} opts  since: how far back to go
 */
export function newSession({ since, now }) {
	return { made: now, touched: now, since: wholeSecond(Math.max(since, EARLIEST)), upTo: wholeSecond(now) + 1000, step: DAY, asked: null, batches: 0, found: 0, skipped: 0, done: false };
}

export const isExpired = (s, now) => now - s.touched > IDLE_MS || now - s.made > MAX_AGE_MS;

/**
 * The next stretch to read. The dates sent are a second wider at each end,
 * because the action leaves out both; the page drops what it gets twice.
 * All text: the Shortcut compares and reads dates from text.
 */
export function ask(s) {
	if (s.done) return { more: "no" };
	const from = Math.max(s.since, wholeSecond(s.upTo - s.step));
	s.asked = { from, to: s.upTo };
	return { more: "yes", from: iso(from - 1000), to: iso(s.upTo + 1000) };
}

/** A run starting, or starting again: whatever was asked last was never answered, so ask for less. */
export function resume(s) {
	if (s.asked) s.step = Math.max(MIN_STEP, (s.asked.to - s.asked.from) / 4);
	return ask(s);
}

/**
 * Take in how many messages a stretch held.
 * @returns {boolean} whether to keep what came with it
 */
export function answered(s, { from, to, count }) {
	// Not what was asked for: a request sent twice, or an old run still going.
	if (!s.asked || from !== iso(s.asked.from - 1000) || to !== iso(s.asked.to + 1000)) return false;
	const span = s.asked.to - s.asked.from;
	if (count >= FULL && span > MIN_STEP) {
		s.step = Math.max(MIN_STEP, span / 4);
		s.asked = null;
		return false;
	}
	if (count >= FULL) s.skipped++; // hundreds in one second; there's no smaller stretch to ask for
	s.upTo = s.asked.from;
	s.asked = null;
	s.found += count;
	s.step = Math.min(MAX_STEP, Math.max(MIN_STEP, span * (count ? Math.min(4, Math.max(0.25, AIM / count)) : 4)));
	if (s.upTo <= s.since || s.batches >= MAX_BATCHES) s.done = true;
	return count > 0 && count < FULL;
}
