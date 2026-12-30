// Deletes imports nobody came back for (see threadcount-relay.js). The page
// deletes its own when it has everything, so this is for closed tabs.

import { createAccess } from "./_shared/experimentAccess.js";
import { isExpired } from "./_shared/threadcountRelay.js";
import { removeSession } from "./threadcount-relay.js";

export const config = { schedule: "*/15 * * * *" };

export default async function handler() {
	const store = createAccess("threadcount_relay").store();
	const { blobs } = await store.list();
	const ids = new Set(blobs.map((b) => b.key.match(/^([0-9a-f]{64})\//)?.[1]).filter(Boolean));
	let removed = 0;
	for (const id of ids) {
		const session = await store.get(`${id}/meta`, { type: "json" });
		if (session && !isExpired(session, Date.now())) continue;
		await removeSession(store, id);
		removed++;
	}
	if (removed) console.log(`threadcount: removed ${removed} old import(s)`);
}
