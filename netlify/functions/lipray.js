// /.netlify/functions/lipray: starts GPT-6.3 Astra reads of short, silent
// webcam clips of someone speaking. The page polls lipray-check.js for each
// read's result. The endpoint contract and the guards on the OpenAI bill are
// shared with xrayder: see _shared/videoRead.js.
//
// Env: LIPRAY_PASSWORD (guests), LIPRAY_OWNER_PASSWORD, and optionally
// LIPRAY_GUEST_MAX_EFFORT, LIPRAY_DAILY_CLIPS, LIPRAY_MODEL
// (_shared/experimentAccess.js). Neither password set → every read is 401.
// Off switch: `netlify blobs:set lipray paused 1`.

import { createStartHandler } from "./_shared/videoRead.js";
import { INSTRUCTIONS, clipPrompt } from "./_shared/lipray.js";

// One clip every 3 s is the fastest the page records; 40 a minute leaves
// room for the password check and a restart while stopping a runaway script.
export const config = {
	rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 40 },
};

export default createStartHandler({ name: "lipray", instructions: INSTRUCTIONS, prompt: clipPrompt });
