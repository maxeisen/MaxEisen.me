// "Open on my phone": from the computer that read the messages to a phone,
// by way of a server that can't read them (netlify/functions/
// threadcount-handoff.js). A new key is made each time. It goes only into
// the QR code, after the #, which browsers keep to themselves; index.html
// takes it out of the address before the site's analytics can see it.

const ENDPOINT = "/.netlify/functions/threadcount-handoff";
/** Where index.html leaves the key on the phone. */
const FOUND = "threadcount-handoff";
const PART = 3 * 1024 * 1024;
const MAX_PARTS = 24;

export class HandoffError extends Error {}

const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromText = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const newKey = () => toText(crypto.getRandomValues(new Uint8Array(32)));
export const isKey = (s) => /^[\w-]{43}$/.test(s ?? "");
export const linkFor = (key, origin = window.location.origin) => `${origin}/experiments/threadcount#phone=${key}`;

/** From the one secret: a key to encrypt with, and an id the server may know. */
async function open(secret) {
	const base = await crypto.subtle.importKey("raw", fromText(secret), "HKDF", false, ["deriveKey", "deriveBits"]);
	const how = (info) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: new TextEncoder().encode(info) });
	const key = await crypto.subtle.deriveKey(how("threadcount encrypt"), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
	const id = new Uint8Array(await crypto.subtle.deriveBits(how("threadcount id"), base, 256));
	return { key, id: [...id].map((b) => b.toString(16).padStart(2, "0")).join("") };
}
// Each key is used for one handoff, so a part's number is a safe nonce. The
// count is sealed in too: parts can't be dropped or swapped unnoticed.
const seal = (n, parts) => ({ name: "AES-GCM", iv: new Uint8Array(12).fill(n, 11), additionalData: new TextEncoder().encode(`${n}/${parts}`) });

async function call(id, query = "", options = {}) {
	for (let tries = 1; ; tries++) {
		let res = null;
		try {
			res = await fetch(`${ENDPOINT}?id=${id}${query}`, { cache: "no-store", ...options });
		} catch {
			/* offline for a moment */
		}
		if (res?.ok) return res;
		if (res?.status === 404) throw new HandoffError("This code has been used or has expired. Make a new one on your computer.");
		if (res?.status === 429 && options.method === "POST") throw new HandoffError("Too many people are doing this today. Try again tomorrow.");
		if (res?.status === 503) throw new HandoffError("Sending to a phone is switched off for now.");
		if (tries >= 4 || (res && res.status < 500 && res.status !== 429)) throw new HandoffError("Couldn't reach the server. Try again.");
		await new Promise((r) => setTimeout(r, 800 * tries));
	}
}

/**
 * @param {Uint8Array} bytes  from pack()
 * @param {{ onProgress?: (share: number) => void, signal?: AbortSignal }} [opts]
 * @returns {Promise<string>} the secret for the QR code
 */
export async function send(bytes, { onProgress = () => {}, signal } = {}) {
	const parts = Math.max(1, Math.ceil(bytes.length / PART));
	if (parts > MAX_PARTS) throw new HandoffError("There are too many messages to send to a phone.");
	const secret = newKey();
	const { key, id } = await open(secret);
	try {
		await call(id, "", { method: "POST", signal });
		for (let n = 0; n < parts; n++) {
			signal?.throwIfAborted();
			const body = await crypto.subtle.encrypt(seal(n, parts), key, bytes.subarray(n * PART, (n + 1) * PART));
			await call(id, `&part=${n}`, { method: "PUT", body, headers: { "content-type": "application/octet-stream" } });
			onProgress((n + 1) / parts);
		}
		await call(id, `&parts=${parts}`, { method: "POST" });
	} catch (err) {
		forget(secret);
		throw err;
	}
	return secret;
}

/** Whether a phone has yet to come for it. */
export async function isWaiting(secret) {
	const { id } = await open(secret);
	const res = await fetch(`${ENDPOINT}?id=${id}`, { cache: "no-store" });
	return res.status !== 404;
}

/** @returns {Promise<Uint8Array>} */
export async function receive(secret, { onProgress = () => {} } = {}) {
	const { key, id } = await open(secret);
	const { parts } = await (await call(id)).json();
	if (!parts) throw new HandoffError("Your computer hasn't finished sending. Try again in a moment.");
	const pieces = [];
	for (let n = 0; n < parts; n++) {
		const sealed = await (await call(id, `&part=${n}`)).arrayBuffer();
		try {
			pieces.push(await crypto.subtle.decrypt(seal(n, parts), key, sealed));
		} catch {
			throw new HandoffError("What arrived was damaged. Make a new code on your computer.");
		}
		onProgress((n + 1) / parts);
	}
	return new Uint8Array(await new Blob(pieces).arrayBuffer());
}

/** Delete it from the server. If that can't be reached, it deletes it itself within the hour. */
export const forget = (secret) => open(secret).then(({ id }) => fetch(`${ENDPOINT}?id=${id}`, { method: "DELETE", keepalive: true })).catch(() => {});

export function scannedKey() {
	try {
		const key = sessionStorage.getItem(FOUND);
		return isKey(key) ? key : null;
	} catch {
		return null;
	}
}
export function clearScanned() {
	try {
		sessionStorage.removeItem(FOUND);
	} catch {
		/* there was nowhere to keep it */
	}
}

// --- the phone's own copy ---------------------------------------------------
// Kept so one scan is enough. Safari may clear it if the page goes unopened
// for a while; then it takes another scan.

const db = () =>
	new Promise((resolve, reject) => {
		const req = indexedDB.open("threadcount", 1);
		req.onupgradeneeded = () => req.result.createObjectStore("kept");
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
async function kept(mode, act) {
	const d = await db();
	try {
		return await new Promise((resolve, reject) => {
			const tx = d.transaction("kept", mode);
			const req = act(tx.objectStore("kept"));
			tx.oncomplete = () => resolve(req.result);
			tx.onerror = tx.onabort = () => reject(tx.error);
		});
	} finally {
		d.close();
	}
}
/** @returns {Promise<boolean>} whether it could be kept */
export const keep = (bytes) => kept("readwrite", (s) => s.put(bytes, "messages")).then(() => true, () => false);
export const load = () => kept("readonly", (s) => s.get("messages")).then((b) => b ?? null, () => null);
export const drop = () => kept("readwrite", (s) => s.delete("messages")).then(() => true, () => false);
