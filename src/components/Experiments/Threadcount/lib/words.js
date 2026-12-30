// The page's line to story.worker.js, which holds the words of every
// one-on-one message: ask it something, get a promise. The story, the quiz,
// the conversation and Ask's "see in conversation" all share the one worker,
// so the file's words are read once.

/**
 * @param {{ demo: true, now: number } | { db: File, wal: File | null }} source
 */
export function openWords(source) {
	const worker = new Worker(new URL("./story.worker.js", import.meta.url), { type: "module" });
	const pending = new Map();
	let nextId = 0;
	let failure = null;

	const failAll = (message) => {
		failure = new Error(message);
		for (const p of pending.values()) p.reject(failure);
		pending.clear();
	};
	worker.onmessage = ({ data: { id, result, error } }) => {
		const p = pending.get(id);
		pending.delete(id);
		if (error) p?.reject(new Error(error));
		else p?.resolve(result);
	};
	worker.onerror = () => failAll("This browser couldn't read the words in your messages. Try a recent Chrome, Safari or Firefox.");
	worker.postMessage(source.demo ? { type: "demo", now: source.now } : { type: "load", db: source.db, wal: source.wal });

	return {
		/** type: "story" | "quiz" | "conversation" | "locate" (see story.worker.js) */
		ask(type, payload) {
			if (failure) return Promise.reject(failure);
			return new Promise((resolve, reject) => {
				const id = nextId++;
				pending.set(id, { resolve, reject });
				worker.postMessage({ type, id, ...payload });
			});
		},
		/** Anything still pending is simply never answered. */
		close() {
			pending.clear();
			worker.terminate();
		},
	};
}
