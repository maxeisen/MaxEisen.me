// /.netlify/functions/threadcount-relay: carries messages from an iPhone's
// Shortcut to the threadcount page that asked for them. Only for people who
// choose to import this way; every other way in keeps messages in the tab.
// See _shared/threadcountRelay.js for how, and for what's stored.
//
//   POST ?do=start  { days }  → { token }            the page; days: how far back, 0 for everything
//   with header x-threadcount-relay: <token>:
//   POST ?do=next             → { more, from, to }   the Shortcut, as a run starts
//   POST ?do=batch  { from, to, count, records } → the same, for the next stretch
//   GET                       → { started, done, batches, found, reached, skipped }
//   GET  ?batch=N             → { records }
//   DELETE                    → { ok }               the page, once it has everything
//
//   404 for a session that's over; 429 too many imports today; 503 paused.
//
// Never log a body here. Sessions left behind are deleted by
// threadcount-relay-cleanup.js.
//
// Env: THREADCOUNT_RELAY_DAILY_IMPORTS (default 50, across everyone).
// Off switch: `netlify blobs:set threadcount_relay paused 1`.

import { createJsonResponder, cacheControl } from "./_shared/http.js";
import { createAccess } from "./_shared/experimentAccess.js";
import * as relay from "./_shared/threadcountRelay.js";

const json = createJsonResponder(cacheControl.none);
const access = createAccess("threadcount_relay", { dailyVar: "DAILY_IMPORTS", dailyDefault: 50 });
const MAX_BODY = 4 * 1024 * 1024;

export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 240 },
};

export async function removeSession(store, id) {
	const { blobs } = await store.list({ prefix: `${id}/` });
	await Promise.all(blobs.map((b) => store.delete(b.key)));
}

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
	const url = new URL(req.url);
	const act = url.searchParams.get("do");
	const store = access.store();
	const now = Date.now();

	if (req.method === "POST" && act === "start") {
		const days = Number((await readBody(req))?.days);
		if (!Number.isFinite(days) || days < 0) return json({ error: "bad_request" }, 400);
		if (await access.isPaused(store)) return json({ error: "paused" }, 503);
		if (!(await access.spendClip(store)).ok) return json({ error: "daily_limit" }, 429);
		const token = relay.newToken();
		await store.setJSON(relay.metaKey(relay.sessionId(token)), relay.newSession({ since: days ? now - days * 864e5 : 0, now }));
		return json({ token });
	}

	const token = req.headers.get("x-threadcount-relay");
	if (!relay.isToken(token)) return json({ error: "not_found" }, 404);
	const id = relay.sessionId(token);
	if (req.method === "DELETE") {
		await removeSession(store, id);
		return json({ ok: true });
	}
	const session = await store.get(relay.metaKey(id), { type: "json" });
	if (!session || relay.isExpired(session, now)) return json({ error: "not_found" }, 404);
	const save = () => store.setJSON(relay.metaKey(id), { ...session, touched: now });

	if (req.method === "GET") {
		const n = url.searchParams.get("batch");
		if (n === null) {
			const { started = false, done, batches, found, upTo, skipped } = session;
			return json({ started, done, batches, found, reached: upTo, skipped });
		}
		const sealed = /^\d{1,5}$/.test(n) ? await store.get(relay.batchKey(id, Number(n))) : null;
		return sealed ? json({ records: relay.unseal(token, sealed) }) : json({ error: "not_found" }, 404);
	}
	if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

	if (act === "next") {
		session.started = true;
		const next = relay.resume(session);
		await save();
		return json(next);
	}
	if (act === "batch") {
		const body = await readBody(req);
		const count = Number(body?.count);
		if (!body || !Number.isInteger(count) || count < 0 || typeof body.records !== "string") return json({ error: "bad_request" }, 400);
		if (relay.answered(session, { from: body.from, to: body.to, count })) {
			await store.set(relay.batchKey(id, session.batches), relay.seal(token, body.records));
			session.batches++;
		}
		const next = relay.ask(session);
		await save();
		return json(next);
	}
	return json({ error: "bad_request" }, 400);
}
