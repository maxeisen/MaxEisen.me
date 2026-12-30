// A folder dropped on the page: an iPhone backup, or Messages' or Contacts'
// own. A backup holds a hundred thousand files, so nothing is listed that
// needn't be: this asks for the few files it knows by name.

import { BACKUP_CONTACTS, BACKUP_FILE } from "./device.js";

const KNOWN = [
	["chat.db"],
	["chat.db-wal"],
	["3d", BACKUP_FILE],
	["31", BACKUP_CONTACTS],
	[BACKUP_FILE], // before iOS 10, a backup was one flat folder
	[BACKUP_CONTACTS],
	["AddressBook-v22.abcddb"],
	["AddressBook-v22.abcddb-wal"],
];
const MOST_INSIDE = 60; // folders looked into, one level down

const get = (dir, method, name) => new Promise((resolve, reject) => dir[method](name, {}, resolve, reject));
const ask = (dir, method, name) => get(dir, method, name).catch(() => null);
const fileOf = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject));

async function walk(dir, path) {
	let at = dir;
	for (const name of path.slice(0, -1)) {
		at = await ask(at, "getDirectory", name);
		if (!at) return null;
	}
	const entry = await ask(at, "getFile", path[path.length - 1]);
	return entry && { entry, at };
}

/**
 * Opens one more file from the folder, later and by its path: a photo from a
 * conversation. Null if it isn't there; throws if it is but can't be opened.
 */
const within = (dir) => async (path) => {
	try {
		let at = dir;
		for (const name of path.slice(0, -1)) at = await get(at, "getDirectory", name);
		return await fileOf(await get(at, "getFile", path[path.length - 1]));
	} catch (err) {
		if (["NotFoundError", "TypeMismatchError"].includes(err?.name)) return null;
		throw err;
	}
};

async function find(dir, path) {
	const found = await walk(dir, path);
	return found && { file: await fileOf(found.entry), dir: found.at.fullPath, folder: within(dir) };
}

async function foldersIn(dir) {
	const reader = dir.createReader();
	const out = [];
	while (out.length < MOST_INSIDE) {
		const batch = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
		if (!batch.length) break;
		out.push(...batch.filter((e) => e.isDirectory));
	}
	return out.slice(0, MOST_INSIDE);
}

const known = async (dir) => (await Promise.all(KNOWN.map((path) => find(dir, path)))).filter(Boolean);
const isMessages = ({ file }) => file.name === BACKUP_FILE || file.name === "chat.db";

async function search(dir) {
	const here = await known(dir);
	const accounts = await ask(dir, "getDirectory", "Sources"); // Contacts keeps one folder for each
	if (accounts) for (const account of await foldersIn(accounts)) here.push(...(await known(account)));
	if (here.length) return here;
	// The folder around it: of several backups, the latest.
	const inside = (await Promise.all((await foldersIn(dir)).map(known))).filter((found) => found.length);
	const when = (found) => found.find(isMessages)?.file.lastModified ?? 0;
	return inside.some((f) => f.some(isMessages)) ? inside.reduce((a, b) => (when(b) > when(a) ? b : a)) : inside.flat();
}

/**
 * What was dropped, for sortFiles(). Call it in the drop event itself: what
 * was dropped can't be asked for later.
 *
 * @param {DataTransfer} transfer
 * @returns {Promise<(File | { file: File, dir: string, folder: (path: string[]) => Promise<File | null> })[]>}
 */
export function dropped(transfer) {
	const entries = [...(transfer.items ?? [])].filter((i) => i.kind === "file").map((i) => i.webkitGetAsEntry?.() ?? null);
	const files = [...transfer.files];
	if (!entries.some((e) => e?.isDirectory)) return Promise.resolve(files);
	return Promise.all(entries.map(async (e, i) => (e?.isDirectory ? search(e) : files[i] ? [files[i]] : []))).then((all) => all.flat());
}

/** What a folder picker gave, for sortFiles(). */
export function picked(files) {
	const all = [...files];
	let at = null; // path → file, made if it's ever needed
	return all.map((file) => {
		const dir = file.webkitRelativePath.split("/").slice(0, -1).join("/");
		const root = file.name === BACKUP_FILE ? dir.replace(/\/3d$/, "") : dir;
		const folder = async (path) => {
			at ??= new Map(all.map((f) => [f.webkitRelativePath, f]));
			return at.get([root, ...path].join("/")) ?? null;
		};
		return { file, dir, folder };
	});
}
