// /.netlify/functions/threadcount-handoff: holds someone's threadcount for a
// few minutes, between the computer that read it and the phone that scans
// for it. It can't be read here: the browser encrypts it first, and the key
// is only in the QR code, after a # that browsers don't send. See
// src/components/Experiments/Threadcount/lib/handoff.js for the other end.
//
//   every call: ?id=<64 hex>, which the two ends work out from the key
//   POST               → { ok } starts one | 409 taken | 429 too many today | 503 paused
//   PUT    ?part=N     body: bytes → { ok }
//   POST   ?parts=N    → { ok }    it's all here
//   GET                → { parts } parts: 0 until it's all here | 404 gone
//   GET    ?part=N     → bytes
//   DELETE             → { ok }    the phone, once it has everything
//
// Anything left after an hour is deleted, by threadcount-handoff-cleanup.js
// or whenever someone starts another.
//
// Env: THREADCOUNT_HANDOFF_DAILY_LIMIT (default 50, across everyone).
// Off switch: `netlify blobs:set threadcount_handoff paused 1`.

import { createJsonResponder, cacheControl } from "./_shared/http.js";
import { createAccess } from "./_shared/experimentAccess.js";

const json = createJsonResponder(cacheControl.none);
const access = createAccess("threadcount_handoff", { dailyVar: "DAILY_LIMIT", dailyDefault: 50 });

export const MAX_PART = 3.5 * 1024 * 1024; // Netlify takes 6 MB, after base64
export const MAX_PARTS = 24;
export const KEPT_MS = 3600e3;

export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 120 },
};

const metaKey = (id) => `${id}/meta`;
const partKey = (id, n) => `${id}/part/${n}`;

async function remove(store, id) {
	const { blobs } = await store.list({ prefix: `${id}/` });
	await Promise.all(blobs.map((b) => store.delete(b.key)));
}

/** Delete everything past its hour. */
export async function sweep(store = access.store(), now = Date.now()) {
	const { blobs } = await store.list();
	const ids = new Set(blobs.map((b) => b.key.match(/^([0-9a-f]{64})\//)?.[1]).filter(Boolean));
	let removed = 0;
	for (const id of ids) {
		const meta = await store.get(metaKey(id), { type: "json" });
		if (meta && now - meta.made < KEPT_MS) continue;
		await remove(store, id);
		removed++;
	}
	return removed;
}

export default async function handler(req) {
	const params = new URL(req.url).searchParams;
	const id = params.get("id") ?? "";
	if (!/^[0-9a-f]{64}$/.test(id)) return json({ error: "bad_request" }, 400);
	const store = access.store();
	const number = (name, max) => (/^\d{1,3}$/.test(params.get(name) ?? "") && Number(params.get(name)) <= max ? Number(params.get(name)) : null);

	if (req.method === "DELETE") {
		await remove(store, id);
		return json({ ok: true });
	}
	const found = await store.get(metaKey(id), { type: "json" });
	const meta = found && Date.now() - found.made < KEPT_MS ? found : null;

	if (req.method === "POST" && !params.has("parts")) {
		if (await access.isPaused(store)) return json({ error: "paused" }, 503);
		if (found) return json({ error: "taken" }, 409);
		if (!(await access.spendClip(store)).ok) return json({ error: "daily_limit" }, 429);
		await sweep(store);
		await store.setJSON(metaKey(id), { made: Date.now(), parts: 0 });
		return json({ ok: true });
	}
	if (!meta) return json({ error: "not_found" }, 404);

	if (req.method === "POST") {
		const parts = number("parts", MAX_PARTS);
		if (!parts || meta.parts) return json({ error: "bad_request" }, 400);
		await store.setJSON(metaKey(id), { ...meta, parts });
		return json({ ok: true });
	}
	const part = number("part", MAX_PARTS - 1);
	if (req.method === "PUT") {
		const bytes = await req.arrayBuffer();
		if (part === null || meta.parts || !bytes.byteLength || bytes.byteLength > MAX_PART) return json({ error: "bad_request" }, 400);
		await store.set(partKey(id, part), bytes);
		return json({ ok: true });
	}
	if (req.method === "GET") {
		if (!params.has("part")) return json({ parts: meta.parts });
		const bytes = part === null ? null : await store.get(partKey(id, part), { type: "arrayBuffer" });
		return bytes ? new Response(bytes, { headers: { "content-type": "application/octet-stream", ...cacheControl.none } }) : json({ error: "not_found" }, 404);
	}
	return json({ error: "Method not allowed" }, 405);
}
