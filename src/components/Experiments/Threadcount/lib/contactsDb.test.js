import { describe, it, expect } from "vitest";
import { contactCards } from "./contactsDb.js";
import { sortFiles } from "./files.js";
import { dropped } from "./folders.js";
import { BACKUP_CONTACTS, BACKUP_FILE } from "./device.js";
import { sqlite, makeDb } from "./testDb.js";

const MAC = `
CREATE TABLE ZABCDRECORD (Z_PK INTEGER PRIMARY KEY, Z_ENT INTEGER, ZFIRSTNAME VARCHAR, ZLASTNAME VARCHAR, ZORGANIZATION VARCHAR);
CREATE TABLE ZABCDPHONENUMBER (Z_PK INTEGER PRIMARY KEY, ZOWNER INTEGER, ZFULLNUMBER VARCHAR);
CREATE TABLE ZABCDEMAILADDRESS (Z_PK INTEGER PRIMARY KEY, ZOWNER INTEGER, ZADDRESS VARCHAR);`;

describe.skipIf(!sqlite)("contactCards", () => {
	it("reads a Mac's address books, recent changes included, joining someone in two accounts", () => {
		const icloud = makeDb((db) => {
			db.exec(MAC);
			db.exec("INSERT INTO ZABCDRECORD VALUES (1, 22, 'Maya', 'Okafor', NULL), (2, 22, NULL, NULL, 'Pottery Studio'), (3, 22, 'No', 'Number', NULL), (4, 19, NULL, NULL, NULL)");
			db.exec("INSERT INTO ZABCDPHONENUMBER VALUES (1, 1, '(416) 555-0142'), (2, 2, '+1 416 555 0100')");
		}, { wal: true });
		const google = makeDb((db) => {
			db.exec(MAC);
			db.exec("INSERT INTO ZABCDRECORD VALUES (1, 22, 'maya', 'okafor', NULL); INSERT INTO ZABCDEMAILADDRESS VALUES (1, 1, 'Maya@Example.com')");
		});
		expect(icloud.wal.length).toBeGreaterThan(0);
		expect(contactCards([icloud, google])).toEqual([
			{ name: "Maya Okafor", keys: ["4165550142", "maya@example.com"] },
			{ name: "Pottery Studio", keys: ["4165550100"] },
		]);
	});

	it("reads an iPhone backup's, keeping two people with one name apart", () => {
		const book = makeDb((db) => {
			db.exec("CREATE TABLE ABPerson (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, First TEXT, Last TEXT, Organization TEXT); CREATE TABLE ABMultiValue (UID INTEGER PRIMARY KEY, record_id INTEGER, property INTEGER, identifier INTEGER, label INTEGER, value TEXT)");
			db.exec("INSERT INTO ABPerson VALUES (1, 'Sam', NULL, NULL), (2, 'Sam', NULL, NULL)");
			db.exec("INSERT INTO ABMultiValue VALUES (1, 1, 3, 0, 0, '604-555-0171'), (2, 2, 4, 0, 0, 'sam@example.com'), (3, 2, 22, 0, 0, 'https://example.com')");
		});
		expect(contactCards([book])).toEqual([{ name: "Sam", keys: ["6045550171"] }, { name: "Sam", keys: ["sam@example.com"] }]);
	});
});

const file = (name, lastModified = 0) => new File(["x"], name, { lastModified });

describe("sortFiles", () => {
	it("pairs each address book with its own -wal", () => {
		const at = (dir, name) => ({ file: file(name), dir });
		const items = [at("a", "AddressBook-v22.abcddb"), at("b", "AddressBook-v22.abcddb-wal"), at("b", "AddressBook-v22.abcddb"), at("a/Images", "chat-photo")];
		const { db, books } = sortFiles(items);
		expect(db).toBeNull(); // out of a folder, an unknown file isn't a guess at the database
		expect(books.map((b) => b.wal)).toEqual([null, items[1].file]);
	});

	it("still takes loose files as before", () => {
		const [db, wal, vcf] = [file("chat.db"), file("chat.db-wal"), file("me.vcf")];
		expect(sortFiles([vcf, wal, db])).toEqual({ db, wal, vcards: [vcf], books: [], folder: null });
		const renamed = file("renamed");
		expect(sortFiles([renamed]).db).toBe(renamed);
	});
});

/** A dropped folder, as the browser hands it over. tree: name → File, or another tree. */
function folder(tree, fullPath = "/top") {
	const entry = (name, v) => (v instanceof File ? { isDirectory: false, fullPath: `${fullPath}/${name}`, file: (ok) => ok(v) } : folder(v, `${fullPath}/${name}`));
	const get = (isDir) => (name, _opts, ok, fail) => (name in tree && !(tree[name] instanceof File) === isDir ? ok(entry(name, tree[name])) : fail(new DOMException("no", "NotFoundError")));
	return {
		isDirectory: true,
		fullPath,
		getFile: get(false),
		getDirectory: get(true),
		createReader: () => {
			let left = Object.entries(tree).map(([name, v]) => entry(name, v));
			return { readEntries: (ok) => ok(left.splice(0, 100)) };
		},
	};
}
const drop = (tree) => dropped({ items: [{ kind: "file", webkitGetAsEntry: () => folder(tree) }], files: [file("top")] }).then(sortFiles);

describe("dropped", () => {
	const backup = (when) => ({ "3d": { [BACKUP_FILE]: file(BACKUP_FILE, when), other: file("other") }, 31: { [BACKUP_CONTACTS]: file(BACKUP_CONTACTS, when) } });

	it("finds the messages and contacts in a backup, or the latest of several", async () => {
		const one = backup(5);
		const found = await drop(one);
		expect(found.db).toBe(one["3d"][BACKUP_FILE]);
		expect(found.books[0].db).toBe(one[31][BACKUP_CONTACTS]);
		// The rest of that backup can be opened later, by path.
		expect(await found.folder(["3d", "other"])).toBe(one["3d"].other);
		expect(await found.folder(["99", "nothing"])).toBeNull();
		const both = { old: backup(5), recent: backup(9) };
		const latest = await drop(both);
		expect(latest.db).toBe(both.recent["3d"][BACKUP_FILE]);
		expect(latest.books.map((b) => b.db)).toEqual([both.recent[31][BACKUP_CONTACTS]]);
	});

	it("finds every account in Contacts' folder, and nothing in a stranger", async () => {
		const name = "AddressBook-v22.abcddb";
		const found = await drop({ [name]: file(name), Sources: { A: { [name]: file(name), [`${name}-wal`]: file(`${name}-wal`) }, B: { [name]: file(name) } } });
		expect(found.books.map((b) => !!b.wal)).toEqual([false, true, false]);
		expect(await drop({ photos: { "a.jpg": file("a.jpg") } })).toEqual({ db: null, wal: null, vcards: [], books: [], folder: null });
	});
});
