// /.netlify/functions/xrayder-check: reports on a read xrayder.js started
// (contract in _shared/videoRead.js). Done reads come back as
// { status: "done", text, backspaces, confidence, typing, observation,
// viewpoint, taps, tokens }. When a read finishes, its clip is deleted.
//
// Its own function so it can have its own rate limit: the page checks every
// few seconds on each of up to 12 reads at once, far more requests than
// starting reads takes, and a check costs nothing on OpenAI.

import { createCheckHandler } from "./_shared/videoRead.js";
import { parseReading } from "./_shared/xrayder.js";

// 12 reads checked every 3 s is 240 a minute.
export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 300 },
};

export default createCheckHandler({ name: "xrayder", parse: parseReading });
