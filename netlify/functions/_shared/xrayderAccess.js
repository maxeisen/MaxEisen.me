// Who may run xrayder reads, how hard they may run them, and how many may run
// per day. Shared by xrayder.js (starts reads) and xrayder-check.js (polls).
//
// Env vars are frozen per deploy, so the password and the limits change only
// on a redeploy. The off switch lives in Blobs so it flips at once without
// one:
//   netlify blobs:set xrayder paused 1      pause every new read
//   netlify blobs:delete xrayder paused     resume

import { getStore } from "@netlify/blobs";
import { getEnv } from "./env.js";
import { secureCompare } from "./secureCompare.js";

export const EFFORTS = ["low", "medium", "high"];
const DEFAULT_GUEST_MAX = "medium";
const DEFAULT_DAILY_CLIPS = 200;

export function xrayderStore() {
	return getStore({ name: "xrayder", consistency: "strong" });
}

/**
 * "owner" (XRAYDER_OWNER_PASSWORD: any effort), "guest" (XRAYDER_PASSWORD:
 * effort capped), or null. Unset passwords match nothing, so with neither
 * set nobody gets in.
 */
export function roleFor(given) {
	const owner = getEnv("XRAYDER_OWNER_PASSWORD");
	if (owner && secureCompare(given, owner)) return "owner";
	const guest = getEnv("XRAYDER_PASSWORD");
	if (guest && secureCompare(given, guest)) return "guest";
	return null;
}

/** The highest effort a role may ask for. */
export function maxEffortFor(role) {
	if (role === "owner") return "high";
	const configured = (getEnv("XRAYDER_GUEST_MAX_EFFORT") || "").toLowerCase();
	return EFFORTS.includes(configured) ? configured : DEFAULT_GUEST_MAX;
}

/**
 * The effort a read actually runs at: what was asked for, held to the role's
 * maximum. Nothing (or nonsense) asked → the role's maximum.
 */
export function effortFor(asked, role) {
	const max = maxEffortFor(role);
	const want = EFFORTS.includes(asked) ? asked : max;
	return EFFORTS.indexOf(want) <= EFFORTS.indexOf(max) ? want : max;
}

export function dailyLimit() {
	const n = Number.parseInt(getEnv("XRAYDER_DAILY_CLIPS"), 10);
	return Number.isFinite(n) && n >= 0 ? n : DEFAULT_DAILY_CLIPS;
}

/** The Blobs key counting one UTC day's clips. */
export function dayKey(date = new Date()) {
	return `clips/${date.toISOString().slice(0, 10)}`;
}

export async function isPaused(store) {
	return (await store.get("paused")) !== null;
}

/**
 * Count one clip against today's budget. Returns { ok, used, limit }; ok is
 * false (and nothing is counted) once the day's limit is reached.
 *
 * Read-then-write, so reads started in the same instant can both slip under
 * the limit: the cap can overshoot by about as many reads as arrive at once.
 * The per-IP rate limit on xrayder.js keeps that small.
 */
export async function spendClip(store, limit = dailyLimit(), date = new Date()) {
	const key = dayKey(date);
	const used = Number.parseInt((await store.get(key)) ?? "0", 10) || 0;
	if (used >= limit) return { ok: false, used, limit };
	await store.set(key, String(used + 1));
	return { ok: true, used: used + 1, limit };
}

/** How many clips are left today, for the page. */
export async function clipsLeft(store, limit = dailyLimit(), date = new Date()) {
	const used = Number.parseInt((await store.get(dayKey(date))) ?? "0", 10) || 0;
	return Math.max(0, limit - used);
}
