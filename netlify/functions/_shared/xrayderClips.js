// OpenAI Files housekeeping for xrayder's uploaded clips.

// Only files xrayder.js uploaded get deleted through these functions.
const CLIP_NAME = /^clip\.(mp4|webm)$/;

export function errorDetail(err) {
	return String(err?.error?.message || err?.message || err).slice(0, 300);
}

/** Delete one uploaded clip. Failures are logged, not thrown: it expires within the hour anyway. */
export async function deleteClip(client, fileId) {
	try {
		const file = await client.files.retrieve(fileId);
		if (!CLIP_NAME.test(file.filename)) return;
		await client.files.delete(fileId);
	} catch (err) {
		console.error("xrayder: could not delete clip", fileId, errorDetail(err));
	}
}
