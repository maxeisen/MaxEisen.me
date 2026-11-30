// What was playing during an activity, for its Strava caption.
//
// Spotify's recently-played list is the only record of listening, and it
// keeps just the last 50 plays. So the songs are read once, at the first
// caption (minutes after the upload, while they're still in that list), and
// kept in their own blob, music.json, rather than on the activity index:
// the index is read whole on every dashboard build and nothing there needs
// them, and keeping them apart keeps them off every public payload.
//
// What's kept per song is its name, its artists and when it played, in
// seconds from the start of the activity. A dozen songs is about a kilobyte.
//
// The timeline. Spotify stamps each play with `played_at`, read here as the
// moment the play finished: a track only joins the list once it has been
// played, and the gaps between consecutive stamps match the duration of the
// later track. A play therefore ran from the previous play's end, or its own
// length before its end if that's later (a pause in between), to its stamp.
// A skipped track is shorter than its length, which the previous end catches.
//
// The highlight is the song under the fastest whole kilometre, by
// grade-adjusted speed where Strava has one: "the song that got you through
// your quickest kilometre". Kilometres are placed on the clock by adding up
// the splits' elapsed times, which include stops, as the activity's clock does.

import { clock } from "./caption.js";

// A song is only "during" the activity when this much of it was.
const MIN_OVERLAP_SEC = 30;
// Up to this many songs are listed by name; more is a count.
export const LIST_MAX = 3;
// A split shorter than this is the tail of the run, not a kilometre.
const WHOLE_SPLIT_M = 900;
// The highlight song has to cover at least this share of the kilometre.
const HIGHLIGHT_SHARE = 0.5;
// Kept to the newest this many activities.
export const MUSIC_KEEP = 120;
const NAME_MAX = 48;

const artistsOf = (track) => (track?.artists || []).map((a) => a?.name).filter(Boolean).join(", ");

/**
 * The songs that played during an activity, in order.
 *
 * @param {object[]} items Spotify recently-played items, any order.
 * @param {{startMs: number, elapsedSec: number}} activity
 * @returns {{name: string, artist: string, fromSec: number, toSec: number}[]}
 */
export function songsDuring(items, { startMs, elapsedSec }) {
	if (!(startMs > 0) || !(elapsedSec > 0)) return [];
	const endSec = elapsedSec;
	const plays = (items || [])
		.map((item) => ({ track: item?.track, endMs: Date.parse(item?.played_at || "") }))
		.filter((p) => p.track?.name && Number.isFinite(p.endMs))
		.sort((a, b) => a.endMs - b.endMs);

	const songs = [];
	let previousEndMs = -Infinity;
	for (const { track, endMs } of plays) {
		const lengthMs = Number(track.duration_ms) || 0;
		const startOfPlay = Math.max(previousEndMs, endMs - lengthMs);
		previousEndMs = endMs;
		const fromSec = Math.max(0, (startOfPlay - startMs) / 1000);
		const toSec = Math.min(endSec, (endMs - startMs) / 1000);
		if (toSec - fromSec < MIN_OVERLAP_SEC) continue;
		songs.push({
			name: String(track.name),
			artist: artistsOf(track),
			fromSec: Math.round(fromSec),
			toSec: Math.round(toSec),
		});
	}
	return songs;
}

/**
 * The stored entry for one activity.
 *
 * @param {object[]} items Spotify recently-played items.
 * @param {object} detail Strava's detailed activity (start_date, elapsed_time).
 * @returns {{songs: object[], fetchedAt: string}|null} null without a clock.
 */
export function musicEntry(items, detail) {
	const startMs = Date.parse(detail?.start_date || "");
	const elapsedSec = Number(detail?.elapsed_time) || 0;
	if (!Number.isFinite(startMs) || !(elapsedSec > 0)) return null;
	return { songs: songsDuring(items, { startMs, elapsedSec }), fetchedAt: new Date().toISOString() };
}

/**
 * The fastest whole kilometre and where it sits on the activity's clock.
 *
 * @param {object[]} [splits] Strava's splits_metric.
 * @returns {{km: number, fromSec: number, toSec: number, paceSecPerKm: number}|null}
 */
export function fastestKm(splits) {
	let at = 0;
	let best = null;
	(Array.isArray(splits) ? splits : []).forEach((split, i) => {
		const elapsed = Number(split?.elapsed_time) || 0;
		const from = at;
		at += elapsed;
		const distance = Number(split?.distance) || 0;
		const speed = Number(split?.average_grade_adjusted_speed) || Number(split?.average_speed) || 0;
		if (distance < WHOLE_SPLIT_M || !(speed > 0) || !(elapsed > 0)) return;
		if (!best || speed > best.speed) best = { km: i + 1, fromSec: from, toSec: at, speed };
	});
	return best && { km: best.km, fromSec: best.fromSec, toSec: best.toSec, paceSecPerKm: 1000 / best.speed };
}

/**
 * The song that played most of a window.
 *
 * @returns {object|null}
 */
export function songOver(songs, { fromSec, toSec }) {
	let best = null;
	let bestOverlap = 0;
	for (const song of songs || []) {
		const overlap = Math.min(toSec, song.toSec) - Math.max(fromSec, song.fromSec);
		if (overlap > bestOverlap) {
			best = song;
			bestOverlap = overlap;
		}
	}
	return best && bestOverlap >= (toSec - fromSec) * HIGHLIGHT_SHARE ? best : null;
}

function short(text) {
	const s = String(text || "").trim();
	return s.length > NAME_MAX ? `${s.slice(0, NAME_MAX - 1).trimEnd()}…` : s;
}

const songLabel = (song) => (song.artist ? `${short(song.name)} — ${short(song.artist)}` : short(song.name));

/**
 * The caption's music lines.
 *
 * Up to LIST_MAX songs are named, one per line. Past that it's a count, and
 * the song under the fastest kilometre stands in for the list. The highlight
 * is only worth a line when there was more than one song to choose from.
 *
 * @param {{songs?: object[]}|null} music the stored entry.
 * @param {object} [options]
 * @param {object[]} [options.splits] Strava's splits_metric, for the highlight.
 * @returns {string[]}
 */
export function musicLines(music, { splits = null } = {}) {
	const songs = music?.songs || [];
	if (songs.length === 0) return [];
	const lines = [];
	if (songs.length <= LIST_MAX) {
		songs.forEach((song, i) => lines.push(`${i === 0 ? "Music    " : "         "}${songLabel(song)}`));
	} else {
		lines.push(`Music    ${songs.length} songs`);
	}
	const fastest = songs.length > 1 ? fastestKm(splits) : null;
	const song = fastest ? songOver(songs, fastest) : null;
	if (song) lines.push(`Fastest km  ${clock(fastest.paceSecPerKm)}/km to ${songLabel(song)}`);
	return lines;
}

/**
 * The stored map, trimmed to the newest MUSIC_KEEP entries.
 *
 * @param {Record<string, {fetchedAt: string}>} map
 * @returns {Record<string, object>}
 */
export function pruneMusic(map) {
	const entries = Object.entries(map || {}).sort(([, a], [, b]) =>
		String(b?.fetchedAt).localeCompare(String(a?.fetchedAt)),
	);
	return Object.fromEntries(entries.slice(0, MUSIC_KEEP));
}
