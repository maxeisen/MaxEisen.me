// Who may run an experiment's video reads (xrayder, lipray), how hard they
// may run them, and how many may run per day. Each experiment reads its own
// env vars, prefixed with its name in capitals, and keeps its own Blobs
// store, so one can be opened to people without opening the other:
//
//   <NAME>_PASSWORD          guests: effort held to <NAME>_GUEST_MAX_EFFORT
//   <NAME>_OWNER_PASSWORD    any effort
//   <NAME>_GUEST_MAX_EFFORT  low | medium | high (default medium)
//   <NAME>_DAILY_CLIPS       reads per UTC day across everyone (default 200;
//                            an experiment can name its own: threadcount
//                            counts THREADCOUNT_DAILY_QUESTIONS)
//
// Env vars are frozen per deploy, so the password and the limits change only
// on a redeploy. The off switch lives in Blobs so it flips at once without
// one:
//   netlify blobs:set <name> paused 1      pause every new read
//   netlify blobs:delete <name> paused     resume

import { getStore } from "@netlify/blobs";
import { getEnv } from "./env.js";
import { secureCompare } from "./secureCompare.js";

export const EFFORTS = ["low", "medium", "high"];
const DEFAULT_GUEST_MAX = "medium";
const DEFAULT_DAILY_CLIPS = 200;

/** The Blobs key counting one UTC day's clips. */
export function dayKey(date = new Date()) {
	return `clips/${date.toISOString().slice(0, 10)}`;
}

/**
 * @param {string} name the experiment, e.g. "xrayder": its env prefix and Blobs store
 * @param {{ dailyVar?: string, dailyDefault?: number }} [opts]
 *   the env var (after the prefix) holding the daily limit, and its default
 */
export function createAccess(name, { dailyVar = "DAILY_CLIPS", dailyDefault = DEFAULT_DAILY_CLIPS } = {}) {
	const env = (key) => getEnv(`${name.toUpperCase()}_${key}`);

	/**
	 * "owner" (any effort), "guest" (effort capped), or null. Unset
	 * passwords match nothing, so with neither set nobody gets in.
	 */
	function roleFor(given) {
		const owner = env("OWNER_PASSWORD");
		if (owner && secureCompare(given, owner)) return "owner";
		const guest = env("PASSWORD");
		if (guest && secureCompare(given, guest)) return "guest";
		return null;
	}

	/** The highest effort a role may ask for. */
	function maxEffortFor(role) {
		if (role === "owner") return "high";
		const configured = (env("GUEST_MAX_EFFORT") || "").toLowerCase();
		return EFFORTS.includes(configured) ? configured : DEFAULT_GUEST_MAX;
	}

	/**
	 * The effort a read actually runs at: what was asked for, held to the
	 * role's maximum. Nothing (or nonsense) asked → the role's maximum.
	 */
	function effortFor(asked, role) {
		const max = maxEffortFor(role);
		const want = EFFORTS.includes(asked) ? asked : max;
		return EFFORTS.indexOf(want) <= EFFORTS.indexOf(max) ? want : max;
	}

	function dailyLimit() {
		const n = Number.parseInt(env(dailyVar), 10);
		return Number.isFinite(n) && n >= 0 ? n : dailyDefault;
	}

	function store() {
		return getStore({ name, consistency: "strong" });
	}

	async function isPaused(s) {
		return (await s.get("paused")) !== null;
	}

	/**
	 * Count one clip against today's budget. Returns { ok, used, limit }; ok
	 * is false (and nothing is counted) once the day's limit is reached.
	 *
	 * Read-then-write, so reads started in the same instant can both slip
	 * under the limit: the cap can overshoot by about as many reads as arrive
	 * at once. The per-IP rate limit on the start function keeps that small.
	 */
	async function spendClip(s, limit = dailyLimit(), date = new Date()) {
		const key = dayKey(date);
		const used = Number.parseInt((await s.get(key)) ?? "0", 10) || 0;
		if (used >= limit) return { ok: false, used, limit };
		await s.set(key, String(used + 1));
		return { ok: true, used: used + 1, limit };
	}

	/** How many clips are left today, for the page. */
	async function clipsLeft(s, limit = dailyLimit(), date = new Date()) {
		const used = Number.parseInt((await s.get(dayKey(date))) ?? "0", 10) || 0;
		return Math.max(0, limit - used);
	}

	return { name, env, roleFor, maxEffortFor, effortFor, dailyLimit, store, isPaused, spendClip, clipsLeft };
}
