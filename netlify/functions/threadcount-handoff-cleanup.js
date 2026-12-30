// Deletes what no phone came for (see threadcount-handoff.js).

import { sweep } from "./threadcount-handoff.js";

export const config = { schedule: "*/15 * * * *" };

export default async function handler() {
	const removed = await sweep();
	if (removed) console.log(`threadcount: removed ${removed} old handoff(s)`);
}
