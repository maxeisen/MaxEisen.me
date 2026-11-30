import { describe, expect, it } from "vitest";
import { fastestKm, musicEntry, musicLines, pruneMusic, songOver, songsDuring } from "./music.js";

const START = Date.parse("2026-11-29T12:00:00Z");
const at = (sec) => new Date(START + sec * 1000).toISOString();
const play = (name, endSec, lengthSec = 200, artist = "Artist") => ({
	track: { name, duration_ms: lengthSec * 1000, artists: [{ name: artist }] },
	played_at: at(endSec),
});

describe("songsDuring", () => {
	it("places each play between the previous end and its own stamp", () => {
		const songs = songsDuring(
			[play("C", 600), play("A", 200), play("B", 400)],
			{ startMs: START, elapsedSec: 600 },
		);
		expect(songs).toEqual([
			{ name: "A", artist: "Artist", fromSec: 0, toSec: 200 },
			{ name: "B", artist: "Artist", fromSec: 200, toSec: 400 },
			{ name: "C", artist: "Artist", fromSec: 400, toSec: 600 },
		]);
	});

	it("drops songs that barely touch the activity", () => {
		const songs = songsDuring(
			// Ended 10 s in; started after the run ended.
			[play("Before", 10), play("During", 300), play("After", 900)],
			{ startMs: START, elapsedSec: 620 },
		);
		expect(songs.map((s) => s.name)).toEqual(["During"]);
	});

	it("starts a play after a pause at its own length, and a skip at the previous end", () => {
		const songs = songsDuring(
			[play("A", 200), play("Skipped", 260), play("After pause", 1000, 200)],
			{ startMs: START, elapsedSec: 1200 },
		);
		expect(songs.find((s) => s.name === "Skipped")).toMatchObject({ fromSec: 200, toSec: 260 });
		expect(songs.find((s) => s.name === "After pause")).toMatchObject({ fromSec: 800, toSec: 1000 });
	});
});

describe("musicEntry", () => {
	it("reads the clock from the detailed activity", () => {
		const entry = musicEntry([play("A", 200)], { start_date: at(0), elapsed_time: 300 });
		expect(entry.songs).toHaveLength(1);
		expect(entry.fetchedAt).toEqual(expect.any(String));
	});
	it("is null without a clock", () => {
		expect(musicEntry([], {})).toBeNull();
	});
});

describe("fastestKm", () => {
	it("places the fastest whole kilometre on the elapsed clock", () => {
		const splits = [
			{ distance: 1000, elapsed_time: 300, average_speed: 3.33 },
			{ distance: 1000, elapsed_time: 240, average_speed: 4.17, average_grade_adjusted_speed: 4.2 },
			{ distance: 1000, elapsed_time: 290, average_speed: 3.45 },
			{ distance: 300, elapsed_time: 50, average_speed: 6 },
		];
		const best = fastestKm(splits);
		expect(best).toMatchObject({ km: 2, fromSec: 300, toSec: 540 });
		expect(Math.round(best.paceSecPerKm)).toBe(238);
	});
});

describe("songOver", () => {
	it("needs the song to cover most of the window", () => {
		const songs = [
			{ name: "A", fromSec: 0, toSec: 320 },
			{ name: "B", fromSec: 320, toSec: 600 },
		];
		expect(songOver(songs, { fromSec: 300, toSec: 540 }).name).toBe("B");
		expect(songOver([{ name: "A", fromSec: 0, toSec: 310 }], { fromSec: 300, toSec: 540 })).toBeNull();
	});
});

describe("musicLines", () => {
	const splits = [
		{ distance: 1000, elapsed_time: 300, average_speed: 3.33 },
		{ distance: 1000, elapsed_time: 240, average_speed: 4.17 },
	];

	it("names a few songs, one per line, with the fastest-km song", () => {
		const music = {
			songs: [
				{ name: "Warm Up", artist: "X", fromSec: 0, toSec: 300 },
				{ name: "Go", artist: "Y, Z", fromSec: 300, toSec: 560 },
			],
		};
		expect(musicLines(music, { splits })).toEqual([
			"Music    Warm Up — X",
			"         Go — Y, Z",
			"Fastest km  4:00/km to Go — Y, Z",
		]);
	});

	it("counts a long list and lets the highlight stand in for it", () => {
		const songs = Array.from({ length: 6 }, (_, i) => ({ name: `S${i}`, artist: "A", fromSec: i * 100, toSec: i * 100 + 100 }));
		songs[3] = { name: "Boost", artist: "B", fromSec: 290, toSec: 560 };
		expect(musicLines({ songs }, { splits })).toEqual(["Music    6 songs", "Fastest km  4:00/km to Boost — B"]);
	});

	it("has no highlight with one song, and nothing with none", () => {
		expect(musicLines({ songs: [{ name: "Only", artist: "A", fromSec: 0, toSec: 600 }] }, { splits })).toEqual([
			"Music    Only — A",
		]);
		expect(musicLines({ songs: [] })).toEqual([]);
		expect(musicLines(null)).toEqual([]);
	});
});

describe("pruneMusic", () => {
	it("keeps the newest entries", () => {
		const map = {};
		for (let i = 0; i < 130; i++) map[i] = { songs: [], fetchedAt: new Date(START + i * 1000).toISOString() };
		const kept = pruneMusic(map);
		expect(Object.keys(kept)).toHaveLength(120);
		expect(kept[129]).toBeDefined();
		expect(kept[0]).toBeUndefined();
	});
});
