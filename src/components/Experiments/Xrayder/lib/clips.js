// Recording the webcam as a run of short, standalone clips.
//
// MediaRecorder's timeslice option would be simpler, but only its first chunk
// carries the container header; later chunks aren't playable on their own.
// So each clip gets its own recorder: start, stop after `ms`, repeat.

// MP4 first: it's the format OpenAI's video guide shows. Chrome (126+) and
// Safari record it; Firefox falls back to WebM.
const PREFERRED_TYPES = [
	"video/mp4;codecs=avc1",
	"video/mp4",
	"video/webm;codecs=vp9",
	"video/webm;codecs=vp8",
	"video/webm",
];

/** The first type this browser can record, or null if it can't record video. */
export function pickMimeType(Recorder = globalThis.MediaRecorder) {
	if (!Recorder?.isTypeSupported) return null;
	return PREFERRED_TYPES.find((t) => Recorder.isTypeSupported(t)) ?? null;
}

/** The bare type the server checks against ("video/mp4" from "video/mp4;codecs=avc1"). */
export function baseType(mimeType) {
	return String(mimeType || "").split(";")[0].trim();
}

// Keystrokes are small, fast movements: frame detail matters more than a
// small file. ~1.5 Mbps puts a 3 s clip around 560 KB.
const BITS_PER_SECOND = 1_500_000;

/**
 * Record one clip from `stream`. Resolves with the Blob once `ms` has passed,
 * or early (with what was recorded so far) if `signal` aborts.
 */
export function recordClip(stream, ms, mimeType, signal) {
	return new Promise((resolve, reject) => {
		const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: BITS_PER_SECOND });
		const chunks = [];
		let timer = null;

		const stop = () => {
			clearTimeout(timer);
			if (recorder.state !== "inactive") recorder.stop();
		};

		recorder.ondataavailable = (e) => {
			if (e.data?.size) chunks.push(e.data);
		};
		recorder.onstop = () => {
			signal?.removeEventListener("abort", stop);
			resolve(new Blob(chunks, { type: baseType(mimeType) }));
		};
		recorder.onerror = (e) => {
			signal?.removeEventListener("abort", stop);
			clearTimeout(timer);
			reject(e.error || new Error("recording failed"));
		};

		signal?.addEventListener("abort", stop, { once: true });
		recorder.start();
		timer = setTimeout(stop, ms);
	});
}
