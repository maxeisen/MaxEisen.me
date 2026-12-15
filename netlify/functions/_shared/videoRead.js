// The two endpoints behind each video-read experiment (xrayder, lipray), as
// handler factories. Each experiment's function files pass in what makes it
// different: its name, the model's instructions, the per-clip prompt, and how
// to parse the reply. Everything else, including the guards on the OpenAI
// bill, is the same for all of them.
//
// Start (<name>.js):
//   GET   password check (no model call)
//         → 200 { ok, role, maxEffort, clipsLeft, paused } | 401
//   POST  start a read. Body: the clip's bytes (video/mp4|webm).
//         Headers: x-<name>-password, Content-Type,
//                  x-<name>-context  (URI-encoded transcript so far)
//                  x-<name>-seconds  (clip length, for the prompt)
//                  x-<name>-effort   (low | medium | high; held to the role's max)
//         → 202 { id, file, effort, clipsLeft }
//         → 429 { error: "daily_limit" }   today's budget is spent
//         → 503 { error: "paused" }        switched off in Blobs
//
// Check (<name>-check.js):
//   GET ?id=…&file=…  (header x-<name>-password)
//   → 200 { status: "pending" }
//   → 200 { status: "done", ...parse(reply), tokens }
//   → 502 { error: "read_failed", detail }
//
// Why reads start in one function and finish in another: at high effort a
// read takes 30 s or more, past the synchronous function limit, so the start
// function begins it in OpenAI's background mode and returns at once, and the
// page polls the check function, which has a looser rate limit of its own.
//
// Guarding the OpenAI bill (see experimentAccess.js): owner and guest
// passwords with an effort ceiling for guests, a daily clip budget, a Blobs
// off switch, and the per-IP rate limits in each function file's `config`.
// (Netlify reads `config` from the function file itself, so it can't come
// from here.)
//
// The clip is uploaded to OpenAI Files with a one-hour expiry and deleted
// when its read finishes. The expiry covers a page closed mid-read.

import OpenAI, { toFile } from "openai";
import { getEnv } from "./env.js";
import { createJsonResponder, cacheControl } from "./http.js";
import { createAccess } from "./experimentAccess.js";
import { deleteClip, errorDetail } from "./videoClips.js";

const jsonResponse = createJsonResponder(cacheControl.none);

// Netlify's synchronous functions take at most 6 MB of request body. A 6 s
// clip at the bitrate the pages record at is under 1.5 MB; anything near the
// limit is a client bug, not a clip worth paying to read.
export const MAX_CLIP_BYTES = 5 * 1024 * 1024;

// Only formats MediaRecorder produces. OpenAI's video guide shows MP4; the
// pages prefer it and fall back to WebM where the browser can't record MP4.
export const CLIP_TYPES = new Set(["video/mp4", "video/webm"]);

export const DEFAULT_MODEL = "gpt-6.3-astra";

const RESPONSE_ID = /^resp_[A-Za-z0-9_-]{1,200}$/;
const FILE_ID = /^file-[A-Za-z0-9_-]{1,200}$/;
const PENDING = new Set(["queued", "in_progress"]);

const passwordOf = (req, name) => req.headers.get(`x-${name}-password`) || "";

function readContext(req, name) {
	const raw = req.headers.get(`x-${name}-context`) || "";
	try {
		return decodeURIComponent(raw);
	} catch {
		return "";
	}
}

/**
 * @param {{ name: string, instructions: string, prompt: (context: string, seconds: number|null) => string }} spec
 */
export function createStartHandler({ name, instructions, prompt }) {
	const access = createAccess(name);

	async function status(role, store) {
		return jsonResponse({
			ok: true,
			role,
			maxEffort: access.maxEffortFor(role),
			clipsLeft: await access.clipsLeft(store),
			paused: await access.isPaused(store),
		});
	}

	async function startRead(req, role, store) {
		const type = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
		if (!CLIP_TYPES.has(type)) return jsonResponse({ error: "unsupported_type" }, 415);

		const bytes = new Uint8Array(await req.arrayBuffer());
		if (bytes.byteLength === 0) return jsonResponse({ error: "empty_clip" }, 400);
		if (bytes.byteLength > MAX_CLIP_BYTES) return jsonResponse({ error: "clip_too_large" }, 413);

		const apiKey = getEnv("OPENAI_API_KEY");
		if (!apiKey) return jsonResponse({ error: "not_configured" }, 503);
		if (await access.isPaused(store)) return jsonResponse({ error: "paused" }, 503);

		const budget = await access.spendClip(store);
		if (!budget.ok) return jsonResponse({ error: "daily_limit", limit: budget.limit }, 429);

		const effort = access.effortFor((req.headers.get(`x-${name}-effort`) || "").toLowerCase(), role);
		const seconds = Number(req.headers.get(`x-${name}-seconds`)) || null;
		const client = new OpenAI({ apiKey });

		let fileId = null;
		try {
			const ext = type === "video/mp4" ? "mp4" : "webm";
			const file = await client.files.create({
				file: await toFile(bytes, `clip.${ext}`, { type }),
				purpose: "user_data",
				expires_after: { anchor: "created_at", seconds: 3600 },
			});
			fileId = file.id;

			const response = await client.responses.create({
				model: access.env("MODEL") || DEFAULT_MODEL,
				background: true,
				// OpenAI rejects background video reads unless store is false
				// ("Background video requests require store=false"), the reverse
				// of background mode's usual store=true rule. Found by a live call.
				store: false,
				reasoning: { effort },
				instructions,
				tools: [{ type: "video_read", execution: "server" }],
				input: [
					{
						role: "user",
						content: [
							{ type: "input_video_reference", execution: "server", file_id: fileId },
							{ type: "input_text", text: prompt(readContext(req, name), seconds) },
						],
					},
				],
				// Reasoning tokens count toward this cap; at high effort a 2k cap
				// cut reads off before any answer.
				max_output_tokens: 25000,
			});

			return jsonResponse({ id: response.id, file: fileId, effort, clipsLeft: budget.limit - budget.used }, 202);
		} catch (err) {
			console.error(`${name}: could not start read:`, errorDetail(err), err?.status || "");
			if (fileId) await deleteClip(client, fileId);
			return jsonResponse({ error: "read_failed", detail: errorDetail(err) }, 502);
		}
	}

	return async function handler(req) {
		if (req.method !== "GET" && req.method !== "POST") {
			return jsonResponse({ error: "Method not allowed" }, 405);
		}
		const role = access.roleFor(passwordOf(req, name));
		if (!role) return jsonResponse({ error: "unauthorized" }, 401);

		const store = access.store();
		return req.method === "GET" ? status(role, store) : startRead(req, role, store);
	};
}

/**
 * @param {{ name: string, parse: (outputText: string) => object }} spec
 */
export function createCheckHandler({ name, parse }) {
	const access = createAccess(name);

	return async function handler(req) {
		if (req.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405);
		if (!access.roleFor(passwordOf(req, name))) return jsonResponse({ error: "unauthorized" }, 401);

		const apiKey = getEnv("OPENAI_API_KEY");
		if (!apiKey) return jsonResponse({ error: "not_configured" }, 503);

		const url = new URL(req.url);
		const id = url.searchParams.get("id") || "";
		const fileId = url.searchParams.get("file") || "";
		if (!RESPONSE_ID.test(id) || !FILE_ID.test(fileId)) return jsonResponse({ error: "bad_id" }, 400);

		const client = new OpenAI({ apiKey });
		let response;
		try {
			response = await client.responses.retrieve(id);
		} catch (err) {
			console.error(`${name}: could not check read`, id, errorDetail(err));
			return jsonResponse({ error: "check_failed", detail: errorDetail(err) }, 502);
		}

		if (PENDING.has(response.status)) return jsonResponse({ status: "pending" });

		await deleteClip(client, fileId);

		if (response.status !== "completed") {
			const why = response.error?.message || response.incomplete_details?.reason || response.status;
			console.error(`${name}: read ended without an answer`, id, why);
			return jsonResponse({ error: "read_failed", detail: `Read ${response.status}: ${why}` }, 502);
		}

		// Total tokens billed for the read, so the page can show what each clip costs.
		const tokens = response.usage?.total_tokens ?? null;
		return jsonResponse({ status: "done", ...parse(response.output_text), tokens });
	};
}
