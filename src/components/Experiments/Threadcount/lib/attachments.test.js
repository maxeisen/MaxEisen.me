import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import { attachmentOf, labelFor, openAttachment, placesOf } from "./attachments.js";
import { picked } from "./folders.js";
import { BACKUP_FILE } from "./device.js";
import { openChat, readMessages, wordRows } from "./chatdb.js";
import { conversation, locate, stretch } from "./conversation.js";
import { pack, unpack } from "./pack.js";
import { sqlite, makeDb, CHAT_SCHEMA, toAppleNs } from "./testDb.js";

const MAC = "~/Library/Messages/Attachments/ab/11/G/IMG_1.HEIC";
const PHONE = "~/Library/SMS/Attachments/ab/11/G/IMG_1.HEIC";

describe("attachmentOf", () => {
	const label = (name, type = null, more = {}) => {
		const a = attachmentOf({ path: `~/Library/Messages/Attachments/a/b/${name}`, name, type, ...more });
		return a && labelFor(a);
	};
	it("says what each thing was", () => {
		expect(["IMG_1.HEIC", "clip.MOV", "Audio Message.caf", "menu.pdf", "song.m4a", "Sam.vcf", "CL.loc.vcf"].map((n) => label(n))).toEqual(["Photo", "Video", "Voice message", "menu.pdf", "song.m4a", "Contact", "Location"]);
		expect(label("no-ending", "image/jpeg")).toBe("Photo");
		expect(label("x.heic", "image/heic", { sticker: 1 })).toBe("Sticker");
		expect(labelFor(attachmentOf({ path: null, name: null, type: null }))).toBe("File");
	});
	it("leaves out a link preview's parts", () => {
		expect(label("0F1E.pluginPayloadAttachment")).toBeNull();
		expect(label("x.png", "image/png", { hidden: 1 })).toBeNull();
	});
});

describe("opening one", () => {
	const sha = (s) => createHash("sha1").update(s).digest("hex");
	const id = sha("MediaDomain-Library/SMS/Attachments/ab/11/G/IMG_1.HEIC");
	it("finds it in Messages' folder, and in a backup by the hash of its place", async () => {
		expect((await placesOf(MAC))[0]).toEqual(["Attachments", "ab", "11", "G", "IMG_1.HEIC"]);
		expect(await placesOf(PHONE)).toEqual([[id.slice(0, 2), id], [id]]);
		expect(await placesOf("/var/mobile/Library/SMS/Attachments/ab/11/G/IMG_1.HEIC")).toEqual(await placesOf(PHONE));
		expect(await placesOf("~/Library/Messages/../../secrets")).toEqual([]);
		expect(await placesOf(null)).toEqual([]);
	});
	it("opens it from a chosen folder, telling the browser what it is", async () => {
		const at = (path) => Object.defineProperty(new File(["abc"], path.split("/").pop()), "webkitRelativePath", { value: path });
		const [db] = picked([at(`UDID/3d/${BACKUP_FILE}`), at(`UDID/${id.slice(0, 2)}/${id}`)]);
		const { blob } = await openAttachment(db.folder, { path: PHONE, type: "image/heic" });
		expect([blob.size, blob.type]).toEqual([3, "image/heic"]);
		const [mac] = picked([at("Messages/chat.db"), at("Messages/Attachments/ab/11/G/IMG_1.HEIC")]);
		expect((await openAttachment(mac.folder, { path: MAC })).blob.size).toBe(3);
		expect(await openAttachment(mac.folder, { path: PHONE })).toEqual({ missing: true });
		expect(await openAttachment(null, { path: MAC })).toEqual({ missing: true });
	});
	it("tells one it isn't allowed to read from one that isn't there", async () => {
		const no = () => Promise.reject(new DOMException("no", "NotReadableError"));
		expect(await openAttachment(async () => ({ size: 5, type: "image/heic", slice: () => ({ arrayBuffer: no }) }), { path: MAC })).toEqual({ blocked: true });
		expect(await openAttachment(no, { path: MAC })).toEqual({ blocked: true });
	});
});

describe.skipIf(!sqlite)("files in chat.db", () => {
	it("puts them on their messages, and on the phone keeps only what they were", async () => {
		const { bytes } = makeDb((db) => {
			db.exec(CHAT_SCHEMA);
			db.exec("INSERT INTO handle (ROWID, id, service) VALUES (1, '+14165550101', 'iMessage'); INSERT INTO chat (ROWID, guid) VALUES (1, 'a'); INSERT INTO chat_handle_join VALUES (1, 1)");
			["\ufffc\ufffc", "https://example.com", "just words", "the menu"].forEach((text, i) => {
				db.prepare("INSERT INTO message (ROWID, guid, text, handle_id, date, is_from_me, cache_has_attachments) VALUES (?, ?, ?, 1, ?, 0, ?)").run(i + 1, `m${i}`, text, toAppleNs(Date.UTC(2026, 0, i + 1)), i === 2 ? 0 : 1);
				db.prepare("INSERT INTO chat_message_join (chat_id, message_id) VALUES (1, ?)").run(i + 1);
			});
			const add = db.prepare("INSERT INTO attachment (ROWID, guid, filename, mime_type, transfer_name) VALUES (?, ?, ?, ?, ?)");
			add.run(1, "1", MAC, "image/heic", "IMG_1.HEIC");
			add.run(2, "2", MAC.replace("HEIC", "MOV"), "video/quicktime", "IMG_1.MOV");
			add.run(3, "3", MAC.replace("IMG_1.HEIC", "A.pluginPayloadAttachment"), null, "A.pluginPayloadAttachment");
			add.run(4, "4", MAC.replace("IMG_1.HEIC", "menu.pdf"), "application/pdf", "menu.pdf");
			db.exec("INSERT INTO message_attachment_join VALUES (1, 1), (1, 2), (2, 3), (4, 4)");
		});
		const words = wordRows(openChat(bytes));
		expect(words.direct.map((r) => [r.text, r.media, r.files?.map(labelFor)])).toEqual([
			[null, true, ["Photo", "Video"]],
			["https://example.com", false, undefined],
			["just words", false, undefined],
			["the menu", true, ["menu.pdf"]],
		]);
		expect(stretch(conversation(words.direct), 0, 4).map((m) => m.files?.length ?? 0)).toEqual([2, 0, 0, 1]);
		expect(locate(words, [{ id: 1, text: null }])[0][1].files[0].path).toBe(MAC);

		const phone = await unpack(await pack({ data: readMessages(bytes), ...words, cards: [] }));
		expect(phone.direct.map((r) => r.files)).toEqual([[{ kind: "photo", name: null }, { kind: "video", name: null }], undefined, undefined, [{ kind: "file", name: "menu.pdf" }]]);
		expect(phone.direct[0].taps).toBeUndefined();
	});
});
