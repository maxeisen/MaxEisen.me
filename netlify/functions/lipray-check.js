// /.netlify/functions/lipray-check: reports on a read lipray.js started
// (contract in _shared/videoRead.js). Done reads come back as
// { status: "done", text, words: [{ word, alternatives, confidence }],
// speaking, confidence, observation, viewpoint, tokens }. When a read
// finishes, its clip is deleted.
//
// Its own function so it can have its own rate limit: the page checks every
// few seconds on each of up to 12 reads at once.

import { createCheckHandler } from "./_shared/videoRead.js";
import { parseLipReading } from "./_shared/lipray.js";

// 12 reads checked every 3 s is 240 a minute.
export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 300 },
};

export default createCheckHandler({ name: "lipray", parse: parseLipReading });
