import { describe, it, expect } from "vitest";
import { openDatabase, parseColumns, varint, SqliteError } from "./sqlite.js";
import { makeDb, sqlite } from "./testDb.js";

describe("varint", () => {
	it("reads one- to nine-byte values", () => {
		expect(varint(Uint8Array.of(0x05), 0)).toEqual([5, 1]);
		expect(varint(Uint8Array.of(0x81, 0x00), 0)).toEqual([128, 2]);
		expect(varint(Uint8Array.of(0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff), 0)[1]).toBe(9);
	});
});

describe("parseColumns", () => {
	it("finds names, the rowid alias and numeric defaults, skipping table constraints", () => {
		const cols = parseColumns(
			'CREATE TABLE t (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, "quoted name" TEXT, [b] INTEGER DEFAULT 7, c TEXT DEFAULT \'x,y\', d NUMERIC(10, 2), UNIQUE (b, c), PRIMARY KEY (b))',
		);
		expect(cols.names).toEqual(["ROWID", "quoted name", "b", "c", "d"]);
		expect(cols.rowidAlias).toBe(0);
		expect(cols.defaults).toEqual([null, null, 7, null, null]);
	});
});

describe("openDatabase", () => {
	it("refuses a file that isn't SQLite", () => {
		expect(() => openDatabase(new TextEncoder().encode("hello".repeat(40)))).toThrow(SqliteError);
	});
});

describe.skipIf(!sqlite)("openDatabase against real SQLite files", () => {
	it("reads every value type, across interior pages", () => {
		const { bytes } = makeDb((db) => {
			db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, small INTEGER, big INTEGER, f REAL, s TEXT, b BLOB, empty TEXT)");
			const insert = db.prepare("INSERT INTO t VALUES (?, ?, ?, ?, ?, ?, NULL)");
			db.exec("BEGIN");
			for (let i = 1; i <= 3000; i++) {
				insert.run(i, i % 2 ? -i : i * 1000, BigInt(i) * 1_000_000_000_000n, i / 4, `row ${i} é`, Uint8Array.of(i & 255, 1, 2));
			}
			db.exec("COMMIT");
		});
		const db = openDatabase(bytes);
		const rows = [...db.rows("t", ["id", "small", "big", "f", "s", "b", "empty", "absent"])];
		expect(rows).toHaveLength(3000);
		expect(rows.map((r) => r[0])).toEqual(Array.from({ length: 3000 }, (_, i) => i + 1));
		const [id, small, big, f, s, b, empty, absent] = rows[1234];
		expect(id).toBe(1235);
		expect(small).toBe(-1235);
		expect(big).toBe(1235 * 1e12);
		expect(f).toBe(1235 / 4);
		expect(s).toBe("row 1235 é");
		expect([...b]).toEqual([1235 & 255, 1, 2]);
		expect(empty).toBeNull();
		expect(absent).toBeUndefined();
		expect(rows[1][1]).toBe(2000);
	});

	it("follows overflow chains, including to reach a column after a long value", () => {
		const long = "x".repeat(20_000);
		const { bytes } = makeDb((db) => {
			db.exec("CREATE TABLE m (id INTEGER PRIMARY KEY, body TEXT, after INTEGER)");
			const insert = db.prepare("INSERT INTO m VALUES (?, ?, ?)");
			for (let i = 1; i <= 50; i++) insert.run(i, i % 3 ? long + i : "short", i * 7);
		});
		const db = openDatabase(bytes);
		const afterOnly = [...db.rows("m", ["id", "after"])];
		expect(afterOnly.map((r) => r[1])).toEqual(Array.from({ length: 50 }, (_, i) => (i + 1) * 7));
		const full = [...db.rows("m", ["body"])];
		expect(full[0][0]).toBe(long + 1);
		expect(full[2][0]).toBe("short");
	});

	it("reads a column added later as its default for rows that predate it", () => {
		const { bytes } = makeDb((db) => {
			db.exec("CREATE TABLE t (a INTEGER); INSERT INTO t VALUES (1);");
			db.exec("ALTER TABLE t ADD COLUMN flag INTEGER DEFAULT 5; INSERT INTO t VALUES (2, 9);");
		});
		expect([...openDatabase(bytes).rows("t", ["a", "flag"])]).toEqual([
			[1, 5],
			[2, 9],
		]);
	});

	it("applies committed WAL frames, and ignores them without the -wal file", () => {
		const { bytes, wal } = makeDb(
			(db) => {
				db.exec("CREATE TABLE t (v TEXT)");
				const insert = db.prepare("INSERT INTO t VALUES (?)");
				db.exec("BEGIN");
				for (let i = 0; i < 500; i++) insert.run(`v${i}`);
				db.exec("COMMIT");
			},
			{ wal: true },
		);
		expect(wal?.length).toBeGreaterThan(32);
		const withWal = [...openDatabase(bytes, { wal }).rows("t", ["v"])];
		expect(withWal).toHaveLength(500);
		expect(withWal.at(-1)).toEqual(["v499"]);
		// Without the log, the table (created in the WAL too) isn't there yet.
		expect(() => [...openDatabase(bytes).rows("t", ["v"])]).toThrow(SqliteError);
	});

	it("stops at the last commit when the log ends mid-transaction or is cut short", () => {
		const { bytes, wal } = makeDb(
			(db) => {
				db.exec("CREATE TABLE t (v INTEGER); INSERT INTO t VALUES (1);");
				db.exec("INSERT INTO t VALUES (2);");
			},
			{ wal: true },
		);
		// Chop off the last frame: the second insert's commit.
		const frame = 24 + 4096;
		const cut = wal.subarray(0, wal.length - frame);
		expect([...openDatabase(bytes, { wal: cut }).rows("t", ["v"])]).toEqual([[1]]);
		// A corrupted frame breaks the checksum chain from there on.
		const bad = wal.slice();
		bad[bad.length - 10] ^= 0xff;
		expect([...openDatabase(bytes, { wal: bad }).rows("t", ["v"])]).toEqual([[1]]);
		expect([...openDatabase(bytes, { wal }).rows("t", ["v"])]).toEqual([[1], [2]]);
	});
});
