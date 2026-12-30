// The page's side of an import from an iPhone (netlify/functions/
// threadcount-relay.js). The token is kept for as long as the browser tab
// is, because iOS may reload the page while Shortcuts is in front.

const URL_ = "/.netlify/functions/threadcount-relay";
const KEY = "threadcount-import";

// ?v=: a new one each time the Shortcut changes, so nobody gets a cached one.
// A Shortcut only ever sends to the site it was made for, so trying PR 194's
// preview takes its own. Remove this and public/preview/ before merging.
export const SHORTCUT = globalThis.location?.hostname === "deploy-preview-194--maxeisen.netlify.app" ? "/preview/threadcount.shortcut?v=2" : "/threadcount.shortcut?v=2";
export const runLink = (token) => `shortcuts://run-shortcut?name=threadcount&input=text&text=${encodeURIComponent(token)}`;

export class RelayError extends Error {}

async function call(query = "", { token, method = "GET", body } = {}) {
	let res;
	try {
		res = await fetch(URL_ + query, { method, headers: { ...(token ? { "x-threadcount-relay": token } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body && JSON.stringify(body), cache: "no-store" });
	} catch {
		throw new Error("offline"); // worth another try
	}
	if (res.ok) return res.json();
	if (res.status === 404) throw new RelayError("That import has ended. Start again.");
	if (res.status === 429 && !token) throw new RelayError("Too many people are importing today. Try again tomorrow, or use a computer.");
	if (res.status === 503) throw new RelayError("Importing from an iPhone is switched off for now.");
	throw new Error(`relay ${res.status}`);
}

export const savedToken = () => sessionStorage.getItem(KEY);

export async function startImport(days) {
	const { token } = await call("?do=start", { method: "POST", body: { days } });
	sessionStorage.setItem(KEY, token);
	return token;
}
export const progress = (token) => call("", { token });
export const batch = async (token, n) => (await call(`?batch=${n}`, { token })).records;
/** Forget it here and there. If the server can't be reached, it deletes it itself within the hour. */
export function endImport(token) {
	sessionStorage.removeItem(KEY);
	return call("", { token, method: "DELETE" }).catch(() => {});
}
