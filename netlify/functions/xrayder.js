// /.netlify/functions/xrayder — starts GPT-6.3 Astra reads of short webcam
// clips. The page polls xrayder-check.js for each read's result.
//
//   GET   password check (no model call)
//         → 200 { ok, role, maxEffort, clipsLeft, paused } | 401
//   POST  start a read. Body: the clip's bytes (video/mp4|webm).
//         Headers: x-xrayder-password, Content-Type,
//                  x-xrayder-context  (URI-encoded transcript so far)
//                  x-xrayder-seconds  (clip length, for the prompt)
//                  x-xrayder-effort   (low | medium | high; held to the role's max)
//         → 202 { id, file, effort, clipsLeft }
//         → 429 { error: "daily_limit" }   today's budget is spent
//         → 503 { error: "paused" }        switched off in Blobs
//
// Why reads start here and finish elsewhere: at high effort a read takes 30 s
// or more, past the synchronous function limit, so this starts it in OpenAI's
// background mode and returns at once.
//
// Guarding the OpenAI bill (see _shared/xrayderAccess.js):
//   - XRAYDER_PASSWORD (guests, effort capped at XRAYDER_GUEST_MAX_EFFORT,
//     default medium) / XRAYDER_OWNER_PASSWORD (any effort). Neither set → 401.
//   - XRAYDER_DAILY_CLIPS reads per UTC day across everyone (default 200).
//   - The rate limit below: per IP, so one script can't take the day's budget
//     in a burst.
//   - `netlify blobs:set xrayder paused 1` stops new reads with no redeploy.
//
// The clip is uploaded to OpenAI Files with a one-hour expiry and deleted
// when its read finishes (in xrayder-check.js). The expiry covers a page
// closed mid-read.

import OpenAI, { toFile } from "openai";
import { getEnv } from "./_shared/env.js";
import { createJsonResponder, cacheControl } from "./_shared/http.js";
import { CLIP_TYPES, INSTRUCTIONS, MAX_CLIP_BYTES, clipPrompt } from "./_shared/xrayder.js";
import { roleFor, maxEffortFor, effortFor, xrayderStore, isPaused, spendClip, clipsLeft } from "./_shared/xrayderAccess.js";
import { deleteClip, errorDetail } from "./_shared/xrayderClips.js";

const jsonResponse = createJsonResponder(cacheControl.none);

// One clip every 2 s is the fastest the page records, so 40 a minute leaves
// room for the password check and a restart while stopping a runaway script.
export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 40 },
};

function readContext(req) {
	const raw = req.headers.get("x-xrayder-context") || "";
	try {
		return decodeURIComponent(raw);
	} catch {
		return "";
	}
}

async function status(role, store) {
	return jsonResponse({
		ok: true,
		role,
		maxEffort: maxEffortFor(role),
		clipsLeft: await clipsLeft(store),
		paused: await isPaused(store),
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
	if (await isPaused(store)) return jsonResponse({ error: "paused" }, 503);

	const budget = await spendClip(store);
	if (!budget.ok) return jsonResponse({ error: "daily_limit", limit: budget.limit }, 429);

	const effort = effortFor((req.headers.get("x-xrayder-effort") || "").toLowerCase(), role);
	const seconds = Number(req.headers.get("x-xrayder-seconds")) || null;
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
			model: getEnv("XRAYDER_MODEL") || "gpt-6.3-astra",
			background: true,
			// OpenAI rejects background video reads unless store is false
			// ("Background video requests require store=false"), the reverse of
			// background mode's usual store=true rule. Found by a live call.
			store: false,
			reasoning: { effort },
			instructions: INSTRUCTIONS,
			tools: [{ type: "video_read", execution: "server" }],
			input: [
				{
					role: "user",
					content: [
						{ type: "input_video_reference", execution: "server", file_id: fileId },
						{ type: "input_text", text: clipPrompt(readContext(req), seconds) },
					],
				},
			],
			// Reasoning tokens count toward this cap; at high effort a 2k cap cut
			// reads off before any answer.
			max_output_tokens: 25000,
		});

		return jsonResponse({ id: response.id, file: fileId, effort, clipsLeft: budget.limit - budget.used }, 202);
	} catch (err) {
		console.error("xrayder: could not start read:", errorDetail(err), err?.status || "");
		if (fileId) await deleteClip(client, fileId);
		return jsonResponse({ error: "read_failed", detail: errorDetail(err) }, 502);
	}
}

export default async function handler(req) {
	if (req.method !== "GET" && req.method !== "POST") {
		return jsonResponse({ error: "Method not allowed" }, 405);
	}
	const role = roleFor(req.headers.get("x-xrayder-password") || "");
	if (!role) return jsonResponse({ error: "unauthorized" }, 401);

	const store = xrayderStore();
	return req.method === "GET" ? status(role, store) : startRead(req, role, store);
}
