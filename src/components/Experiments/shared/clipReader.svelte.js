// The engine behind the video-read experiments (xrayder, lipray): password,
// camera, and the queue of clips being read. Each page makes one ClipReader
// during component init and renders its state; the page decides what a
// finished read does to its transcript.
//
// GPT-6.3 Astra has no Realtime endpoint, so this isn't a live stream: the
// reader records back-to-back clips (clips.js) and posts each one to the
// experiment's function. A read takes far longer than the clip it reads (30 s+
// at high effort), longer than a function may run, so each read is two
// steps: a POST starts it in OpenAI's background mode, then the reader polls
// <name>-check until it's done (netlify/functions/_shared/videoRead.js). Up
// to MAX_IN_FLIGHT reads run at once and their results are handed to the page
// in clip order. Each read's context is the transcript as it stood when the
// clip was sent, so it can lag a clip or two behind. If reads still fall
// behind, the oldest waiting clip is dropped (logged as skipped) so the page
// stays close to live rather than drifting further back.
//
// Reading needs a password, because every clip is billed to the site's
// OpenAI key. The server also holds each password to an effort ceiling, caps
// clips per day, rate-limits per IP and has an off switch; the reader only
// reports those.

import { onMount, onDestroy } from "svelte";
import { pickMimeType, baseType, recordClip } from "./clips.js";

// A session's spend cap: at 3 s a clip this is about three minutes.
const MAX_CLIPS = 60;
// Stop after this many failed reads in a row rather than keep paying for them.
const MAX_FAILURES = 3;
// Reads at once, and clips allowed to wait for one before the oldest is dropped.
// At high effort a read takes 30 s+; 12 at once keeps up with 3 s clips.
const MAX_IN_FLIGHT = 12;
const MAX_WAITING = 2;
// How often to check on a read, and when to give up on one.
// 3 s keeps 12 reads under the check function's per-IP limit.
const POLL_MS = 3000;
const READ_TIMEOUT_MS = 5 * 60_000;

export const EFFORTS = [
	{ value: "low", label: "Low (fastest)" },
	{ value: "medium", label: "Medium" },
	{ value: "high", label: "High (most careful)" },
];

export const STATUS_TONE = { done: "good", reading: "info", queued: "neutral", recording: "accent", skipped: "warn", error: "bad" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ClipReader {
	// --- access: from the server's password check ---
	password = $state(null);
	maxEffort = $state("high");
	clipsLeft = $state(null);
	paused = $state(false);

	// --- camera ---
	stream = $state(null);
	cameraError = $state("");
	mimeType = typeof window !== "undefined" ? pickMimeType() : null;

	// --- reading ---
	clipSeconds = $state(3);
	effort = $state("high");
	reading = $state(false);
	log = $state([]); // newest first
	notice = $state("");

	allowedEfforts = $derived(EFFORTS.slice(0, EFFORTS.findIndex((e) => e.value === this.maxEffort) + 1));
	readMs = $derived.by(() => {
		const done = this.log.filter((c) => c.status === "done" && c.ms);
		return done.length ? Math.round(done.reduce((s, c) => s + c.ms, 0) / done.length) : null;
	});

	#controller = null;
	#waiting = [];         // clips recorded but not yet sent
	#inFlight = 0;
	#results = new Map();  // clip n → reading (null for a clip with none)
	#nextToApply = 1;      // the clip whose result goes to the page next
	#failures = 0;
	#clipNumber = 0;
	#destroyed = false;

	/**
	 * Call during component init.
	 * @param {object} spec
	 * @param {string} spec.name      the function name and header prefix ("xrayder")
	 * @param {string} spec.title     how the page calls itself in messages
	 * @param {() => string} spec.context  the transcript so far, sent with each clip
	 * @param {(reading: object) => void} spec.onReading  a finished read, in clip order
	 * @param {(reading: object) => object} [spec.describe]  extra fields for the clip log
	 * @param {number} [spec.clipSeconds]
	 */
	constructor({ name, title, context, onReading, describe = () => ({}), clipSeconds = 3 }) {
		this.name = name;
		this.title = title;
		this.endpoint = `/.netlify/functions/${name}`;
		this.checkEndpoint = `/.netlify/functions/${name}-check`;
		this.storageKey = `${name}Password`;
		this.context = context;
		this.onReading = onReading;
		this.describe = describe;
		this.clipSeconds = clipSeconds;
		this.password = this.#readSaved();

		// Hold the selection to what this password allows (the server does too).
		$effect(() => {
			if (!this.allowedEfforts.some((e) => e.value === this.effort)) this.effort = this.maxEffort;
		});

		// A password saved from an earlier visit: refresh what it allows (and
		// drop it if it's no longer accepted).
		onMount(() => {
			if (!this.password) return;
			this.checkAccess(this.password).then((status) => { if (status === 401) this.lock(); }).catch(() => {});
		});

		onDestroy(() => {
			this.#destroyed = true;
			this.stopReading();
			this.stream?.getTracks().forEach((t) => t.stop());
		});
	}

	// --- access ----------------------------------------------------------

	#header() {
		return `x-${this.name}-password`;
	}

	#readSaved() {
		try { return sessionStorage.getItem(this.storageKey); } catch { return null; }
	}

	/** Ask the server what this password allows. Returns the HTTP status. */
	async checkAccess(pw) {
		const res = await fetch(this.endpoint, { headers: { [this.#header()]: pw } });
		if (res.ok) {
			const data = await res.json().catch(() => ({}));
			this.maxEffort = data.maxEffort || "medium";
			this.clipsLeft = data.clipsLeft ?? null;
			this.paused = Boolean(data.paused);
		}
		return res.status;
	}

	/** Try a password. Returns an error message, or "" once unlocked. */
	async unlock(pw) {
		try {
			const status = await this.checkAccess(pw);
			if (status === 401) return "Wrong password.";
			if (status === 429) return "Too many tries. Wait a minute and try again.";
			if (status !== 200) return "Service unavailable. Try again later.";
			try { sessionStorage.setItem(this.storageKey, pw); } catch {}
			this.password = pw;
			return "";
		} catch {
			return "Network error. Try again.";
		}
	}

	lock = () => {
		this.stopReading();
		try { sessionStorage.removeItem(this.storageKey); } catch {}
		this.password = null;
	};

	// --- camera ----------------------------------------------------------

	startCamera = async () => {
		this.cameraError = "";
		if (!navigator.mediaDevices?.getUserMedia) {
			this.cameraError = "This browser can't open a camera.";
			return;
		}
		try {
			// Video only: no experiment here listens, and netlify.toml blocks
			// the microphone on these paths anyway.
			this.stream = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
			});
		} catch (err) {
			this.cameraError = err?.name === "NotAllowedError"
				? "Camera access was blocked. Allow it in the browser's site settings and try again."
				: err?.name === "NotFoundError"
					? "No camera found."
					: "Couldn't open the camera.";
		}
	};

	stopCamera = () => {
		this.stopReading();
		this.stream?.getTracks().forEach((t) => t.stop());
		this.stream = null;
	};

	// --- reading ---------------------------------------------------------

	#addLog(entry) {
		this.log = [entry, ...this.log].slice(0, 40);
		return this.log[0];
	}

	/** Drop finished clips from the log (for a page's Clear). */
	clearLog() {
		this.log = this.log.filter((c) => c.status === "recording" || c.status === "reading" || c.status === "queued");
	}

	startReading = async () => {
		if (!this.stream || !this.mimeType || this.reading) return;
		this.reading = true;
		this.notice = "";
		this.#failures = 0;
		this.#controller = new AbortController();
		const { signal } = this.#controller;
		// No reset of results/nextToApply: clip numbers keep counting across
		// sessions and every clip settles, so reads still in flight from the
		// last session land in order ahead of this one's.

		let recorded = 0;
		while (!signal.aborted && recorded < MAX_CLIPS) {
			const entry = this.#addLog({ n: ++this.#clipNumber, status: "recording" });
			let blob;
			try {
				blob = await recordClip(this.stream, this.clipSeconds * 1000, this.mimeType, signal);
			} catch {
				this.#settle(entry, "error", "Recording failed.");
				break;
			}
			recorded++;
			// A clip cut short by Stop is too short to be worth reading.
			if (signal.aborted) { this.#settle(entry, "skipped", "Stopped."); break; }
			this.#enqueue(entry, blob);
		}
		if (recorded >= MAX_CLIPS) this.notice = `Stopped after ${MAX_CLIPS} clips to cap the cost. Start again to keep going.`;
		this.reading = false;
	};

	// Reads already sent are left to finish and still land in the transcript.
	stopReading = () => {
		this.#controller?.abort();
		this.#controller = null;
		for (const job of this.#waiting) this.#settle(job.entry, "skipped", "Stopped.");
		this.#waiting = [];
	};

	/** Mark a clip finished with no reading, so later clips aren't held up behind it. */
	#settle(entry, status, note) {
		entry.status = status;
		entry.note = note;
		this.#results.set(entry.n, null);
		this.#applyInOrder();
	}

	#applyInOrder() {
		while (this.#results.has(this.#nextToApply)) {
			const reading = this.#results.get(this.#nextToApply);
			this.#results.delete(this.#nextToApply);
			if (reading) this.onReading(reading);
			this.#nextToApply++;
		}
	}

	#enqueue(entry, blob) {
		entry.status = "queued";
		this.#waiting.push({ entry, blob, seconds: this.clipSeconds, effort: this.effort });
		while (this.#waiting.length > MAX_WAITING) {
			this.#settle(this.#waiting.shift().entry, "skipped", "Skipped: reads fell behind, so the oldest waiting clip was dropped.");
		}
		this.#pump();
	}

	#pump() {
		while (this.#inFlight < MAX_IN_FLIGHT && this.#waiting.length) {
			const job = this.#waiting.shift();
			this.#inFlight++;
			this.#read(job).finally(() => {
				this.#inFlight--;
				this.#pump();
			});
		}
	}

	/** Refusals that end the session; anything else is one failed read. */
	#fatal(entry, res, data) {
		const end = (note, message) => {
			this.#settle(entry, "error", note);
			if (message) this.notice = message;
			this.stopReading();
			return true;
		};
		if (res.status === 401) { this.#settle(entry, "error", "Password no longer accepted."); this.lock(); return true; }
		if (res.status === 429 && data?.error === "daily_limit") {
			this.clipsLeft = 0;
			return end("Daily limit reached.", "Today's clip budget is used up. It resets at midnight UTC.");
		}
		// Netlify's per-IP rate limit answers before the function runs, so no JSON body.
		if (res.status === 429) return end("Rate limited.", "Too many requests too quickly. Wait a minute, then start again.");
		if (res.status === 503 && data?.error === "paused") {
			this.paused = true;
			return end("Paused.", `${this.title} is switched off for now.`);
		}
		if (res.status === 503) return end("The model isn't configured on this deploy.");
		return false;
	}

	async #read({ entry, blob, seconds, effort }) {
		entry.status = "reading";
		entry.effort = effort;
		const started = Date.now();
		const prefix = `x-${this.name}`;
		try {
			const res = await fetch(this.endpoint, {
				method: "POST",
				headers: {
					"Content-Type": baseType(this.mimeType),
					[`${prefix}-password`]: this.password ?? "",
					[`${prefix}-context`]: encodeURIComponent(this.context().slice(-200)),
					[`${prefix}-seconds`]: String(seconds),
					[`${prefix}-effort`]: effort,
				},
				body: blob,
			});
			const begun = await res.json().catch(() => ({}));
			if (this.#fatal(entry, res, begun)) return;
			if (typeof begun.clipsLeft === "number") this.clipsLeft = begun.clipsLeft;
			if (!res.ok) throw new Error(begun?.detail || begun?.error || `HTTP ${res.status}`);

			const query = new URLSearchParams({ id: begun.id, file: begun.file });
			let data;
			while (true) {
				if (this.#destroyed) return;
				if (Date.now() - started > READ_TIMEOUT_MS) throw new Error("Gave up after 5 minutes.");
				await sleep(POLL_MS);
				const check = await fetch(`${this.checkEndpoint}?${query}`, { headers: { [`${prefix}-password`]: this.password ?? "" } });
				data = await check.json().catch(() => ({}));
				if (this.#fatal(entry, check, data)) return;
				if (!check.ok) throw new Error(data?.detail || data?.error || `HTTP ${check.status}`);
				if (data.status === "done") break;
			}

			this.#failures = 0;
			Object.assign(entry, {
				status: "done",
				ms: Date.now() - started,
				tokens: data.tokens,
				viewpoint: data.viewpoint,
				text: data.text,
				confidence: data.confidence,
				note: data.observation,
				...this.describe(data),
			});
			this.#results.set(entry.n, data);
			this.#applyInOrder();
		} catch (err) {
			this.#settle(entry, "error", err?.message || "Read failed.");
			if (++this.#failures >= MAX_FAILURES) {
				this.notice = `Stopped after ${MAX_FAILURES} failed reads in a row.`;
				this.stopReading();
			}
		}
	}
}
