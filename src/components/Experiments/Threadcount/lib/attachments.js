// What was sent in a message besides words. chat.db has each file's name,
// type and place; the files themselves are in a folder beside it, there only
// if that folder was dropped (folders.js).

/**
 * @typedef {{ kind: "photo" | "sticker" | "video" | "voice" | "audio" | "contact" | "location" | "file",
 *   name: string | null, type?: string | null, path?: string | null }} Attachment
 *   type and path are missing on a phone, which never has the files
 */

const BY_ENDING = [
	[/\.loc\.vcf$/i, "location"],
	[/\.vcf$/i, "contact"],
	[/^audio message.*\.\w+$|\.amr$/i, "voice"],
	[/\.(jpe?g|png|gif|heic|heif|webp|tiff?|bmp)$/i, "photo"],
	[/\.(mov|mp4|m4v|3gp)$/i, "video"],
	[/\.(m4a|mp3|wav|aac|caf|aiff?)$/i, "audio"],
];

const LABELS = { photo: "Photo", sticker: "Sticker", video: "Video", voice: "Voice message", audio: "Audio", contact: "Contact", location: "Location", file: "File" };

/** One row of Messages' attachment table, or null if it's a link preview's, which nobody sent. */
export function attachmentOf({ path, type, name, sticker, hidden }) {
	const file = String(name || path || "").split("/").pop();
	if (hidden || /\.pluginPayloadAttachment$/i.test(file) || /\.pluginPayloadAttachment$/i.test(path ?? "")) return null;
	const byType = /^(image|video|audio)\//.exec(type ?? "")?.[1];
	const kind = sticker ? "sticker" : (BY_ENDING.find(([re]) => re.test(file))?.[1] ?? { image: "photo", video: "video", audio: "audio" }[byType] ?? "file");
	return { kind, name: file || null, type: type || null, path: path || null };
}

/** "Photo", "Voice message", or a document's own name. */
export const labelFor = ({ kind, name }) => ((kind === "file" || kind === "audio") && name ? name : LABELS[kind]);

/** Whether it can be looked at or played here, rather than only saved. */
export const isPicture = ({ kind }) => kind === "photo" || kind === "sticker";
export const canShow = (a) => isPicture(a) || ["video", "voice", "audio"].includes(a.kind);

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Where a file is, inside the folder that was dropped: as Messages names it
 * on a Mac, or as an iPhone backup does, by the SHA-1 of its place on the
 * phone. More than one place to try, as arrays of names.
 */
export async function placesOf(path) {
	const [, inLibrary] = /(?:^|\/)(Library\/(?:Messages|SMS)\/.+)$/.exec(path ?? "") ?? [];
	if (!inLibrary || inLibrary.split("/").includes("..")) return [];
	const places = [];
	if (inLibrary.startsWith("Library/Messages/")) places.push(inLibrary.split("/").slice(2));
	const id = hex(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(`MediaDomain-${inLibrary}`)));
	places.push([id.slice(0, 2), id], [id]); // before iOS 10, a backup was one flat folder
	return places;
}

/**
 * @param {((path: string[]) => Promise<File | null>) | null} folder
 * @param {Attachment} attachment
 * @returns {Promise<{ blob: Blob } | { missing: true } | { blocked: true }>}
 *   missing: it isn't there, as when it's only in iCloud; blocked: it is, but
 *   can't be read, as when macOS protects the folder it's in
 */
export async function openAttachment(folder, { path, type }) {
	let blocked = false;
	for (const place of folder ? await placesOf(path) : []) {
		try {
			const file = await folder(place);
			if (!file?.size) continue;
			// A picture that can't be read fails just like one in a format the
			// browser doesn't know, so find out here.
			await file.slice(0, 16).arrayBuffer();
			// A backup's files have no ending to tell a browser what they are.
			return { blob: file.type || !type ? file : file.slice(0, file.size, type) };
		} catch {
			blocked = true;
		}
	}
	return blocked ? { blocked } : { missing: true };
}
