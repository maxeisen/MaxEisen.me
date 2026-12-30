// /.netlify/functions/threadcount: turns a question about someone's iMessage
// history into SQLite, for threadcount's "Ask" box. Only the question (and
// today's date) arrives here; the messages stay in the browser, which runs
// the SQL this returns. See _shared/threadcount.js for the schema and prompt.
//
//   GET   password check (no model call)
//         → 200 { ok, role, questionsLeft, paused } | 401
//   POST  JSON { question, today?, hasSelected?, hasGroup?, retry?: { sql, error } }
//         header x-threadcount-password
//         → 200 { sql, explanation, questionsLeft }
//         → 400 bad question | 401 | 429 { error: "daily_limit" } | 503 paused / not configured | 502 model failed
//
// Env: THREADCOUNT_PASSWORD (guests), THREADCOUNT_OWNER_PASSWORD, and
// optionally THREADCOUNT_DAILY_QUESTIONS (default 200, across everyone) and
// THREADCOUNT_MODEL (default gpt-5.4-mini). Neither password set → every
// call is 401. Off switch: `netlify blobs:set threadcount paused 1`.

import OpenAI from "openai";
import { getEnv } from "./_shared/env.js";
import { createJsonResponder, cacheControl } from "./_shared/http.js";
import { createAccess } from "./_shared/experimentAccess.js";
import { errorDetail } from "./_shared/videoClips.js";
import { INSTRUCTIONS, REPLY_FORMAT, MAX_QUESTION, questionPrompt, parseReply } from "./_shared/threadcount.js";

const jsonResponse = createJsonResponder(cacheControl.none);
const access = createAccess("threadcount", { dailyVar: "DAILY_QUESTIONS", dailyDefault: 200 });

export const DEFAULT_MODEL = "gpt-5.4-mini";
const MAX_BODY = 16 * 1024;

// A question takes a few seconds to answer; 20 a minute is more than anyone
// types, and stops a script from spending the day's budget in one go.
export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 20 },
};

/** Reasoning models take an effort; others reject the parameter. */
const isReasoningModel = (model) => /^(gpt-5|o\d)/.test(model);

async function readBody(req) {
	const text = await req.text();
	if (text.length > MAX_BODY) return null;
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

export default async function handler(req) {
	if (req.method !== "GET" && req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
	const role = access.roleFor(req.headers.get("x-threadcount-password") || "");
	if (!role) return jsonResponse({ error: "unauthorized" }, 401);
	const store = access.store();

	if (req.method === "GET") {
		return jsonResponse({ ok: true, role, questionsLeft: await access.clipsLeft(store), paused: await access.isPaused(store) });
	}

	const body = await readBody(req);
	const question = typeof body?.question === "string" ? body.question.trim() : "";
	if (!question || question.length > MAX_QUESTION) return jsonResponse({ error: "bad_question" }, 400);

	const apiKey = getEnv("OPENAI_API_KEY");
	if (!apiKey) return jsonResponse({ error: "not_configured" }, 503);
	if (await access.isPaused(store)) return jsonResponse({ error: "paused" }, 503);
	const budget = await access.spendClip(store);
	if (!budget.ok) return jsonResponse({ error: "daily_limit", limit: budget.limit }, 429);

	const model = access.env("MODEL") || DEFAULT_MODEL;
	const retry = body.retry && typeof body.retry.sql === "string" ? { sql: body.retry.sql, error: String(body.retry.error || "") } : null;
	try {
		const client = new OpenAI({ apiKey });
		const response = await client.responses.create({
			model,
			...(isReasoningModel(model) ? { reasoning: { effort: "low" } } : {}),
			instructions: INSTRUCTIONS,
			input: questionPrompt({ question, today: String(body.today || ""), hasSelected: body.hasSelected === true, hasGroup: body.hasGroup === true, retry }),
			text: { format: REPLY_FORMAT },
			store: false,
			max_output_tokens: 4000,
		});
		const { sql, explanation } = parseReply(response.output_text);
		return jsonResponse({ sql, explanation, questionsLeft: budget.limit - budget.used });
	} catch (err) {
		console.error("threadcount: could not write a query:", errorDetail(err), err?.status || "");
		return jsonResponse({ error: "model_failed", detail: errorDetail(err) }, 502);
	}
}
