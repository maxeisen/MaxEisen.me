// /.netlify/functions/xrayder: starts GPT-6.3 Astra reads of short webcam
// clips of someone typing on a phone. The page polls xrayder-check.js for
// each read's result. The endpoint contract and the guards on the OpenAI bill
// are shared with lipray: see _shared/videoRead.js.
//
// Env: XRAYDER_PASSWORD (guests), XRAYDER_OWNER_PASSWORD, and optionally
// XRAYDER_GUEST_MAX_EFFORT, XRAYDER_DAILY_CLIPS, XRAYDER_MODEL
// (_shared/experimentAccess.js). Neither password set → every read is 401.
// Off switch: `netlify blobs:set xrayder paused 1`.

import { createStartHandler } from "./_shared/videoRead.js";
import { INSTRUCTIONS, clipPrompt } from "./_shared/xrayder.js";

// One clip every 2 s is the fastest the page records, so 40 a minute leaves
// room for the password check and a restart while stopping a runaway script.
export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 40 },
};

export default createStartHandler({ name: "xrayder", instructions: INSTRUCTIONS, prompt: clipPrompt });
