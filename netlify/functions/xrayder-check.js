// /.netlify/functions/xrayder-check — reports on a read xrayder.js started.
//
//   GET ?id=…&file=…  (header x-xrayder-password)
//   → 200 { status: "pending" }
//   → 200 { status: "done", text, backspaces, confidence, typing,
//           observation, viewpoint, taps, tokens }
//   → 502 { error: "read_failed", detail }
//
// Its own function so it can have its own rate limit: the page checks every
// few seconds on each of up to 12 reads at once, far more requests than
// starting reads takes, and a check costs nothing on OpenAI.
//
// When a read finishes, one way or another, its clip is deleted.

import OpenAI from "openai";
import { getEnv } from "./_shared/env.js";
import { createJsonResponder, cacheControl } from "./_shared/http.js";
import { parseReading } from "./_shared/xrayder.js";
import { roleFor } from "./_shared/xrayderAccess.js";
import { deleteClip, errorDetail } from "./_shared/xrayderClips.js";

const jsonResponse = createJsonResponder(cacheControl.none);

// 12 reads checked every 3 s is 240 a minute.
export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 300 },
};

const RESPONSE_ID = /^resp_[A-Za-z0-9_-]{1,200}$/;
const FILE_ID = /^file-[A-Za-z0-9_-]{1,200}$/;
const PENDING = new Set(["queued", "in_progress"]);

export default async function handler(req) {
	if (req.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405);
	if (!roleFor(req.headers.get("x-xrayder-password") || "")) return jsonResponse({ error: "unauthorized" }, 401);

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
		console.error("xrayder: could not check read", id, errorDetail(err));
		return jsonResponse({ error: "check_failed", detail: errorDetail(err) }, 502);
	}

	if (PENDING.has(response.status)) return jsonResponse({ status: "pending" });

	await deleteClip(client, fileId);

	if (response.status !== "completed") {
		const why = response.error?.message || response.incomplete_details?.reason || response.status;
		console.error("xrayder: read ended without an answer", id, why);
		return jsonResponse({ error: "read_failed", detail: `Read ${response.status}: ${why}` }, 502);
	}

	const reading = parseReading(response.output_text);
	// Total tokens billed for the read, so the page can show what each clip costs.
	const tokens = response.usage?.total_tokens ?? null;
	return jsonResponse({ status: "done", ...reading, tokens });
}
