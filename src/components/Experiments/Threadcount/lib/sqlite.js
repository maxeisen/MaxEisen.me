// A small read-only SQLite reader: enough to scan whole tables out of a
// database file that's already in memory, with its write-ahead log (-wal)
// applied when there is one. No SQL, no indexes, no writes.
//
// Written for threadcount, which reads Messages' chat.db in the browser, so
// it follows the file format spec (https://www.sqlite.org/fileformat2.html)
// only as far as a rowid table scan needs:
//   - the 100-byte header (page size, reserved bytes, text encoding)
//   - table b-trees (interior and leaf pages) and overflow chains
//   - the record format
//   - WAL frames, taking each page's newest copy up to the last valid commit
//
// openDatabase(bytes, { wal }) → { tables(), columns(name), rows(name, cols) }

const HEADER = "SQLite format 3\0";
const WAL_MAGIC_LE = 0x377f0682;
const WAL_MAGIC_BE = 0x377f0683;

export class SqliteError extends Error {}

/** Big-endian unsigned read of `n` (1–4) bytes. */
function uint(bytes, at, n) {
	let v = 0;
	for (let i = 0; i < n; i++) v = v * 256 + bytes[at + i];
	return v;
}

/**
 * A varint at `at`: returns [value, length]. Values past 2^53 lose
 * precision, which nothing this reader is used for cares about.
 */
export function varint(bytes, at) {
	let v = 0;
	for (let i = 0; i < 8; i++) {
		const b = bytes[at + i];
		v = v * 128 + (b & 0x7f);
		if (b < 0x80) return [v, i + 1];
	}
	return [v * 256 + bytes[at + 8], 9];
}

/** A WAL's committed pages: Map(pageNumber → Uint8Array), or null. */
function readWal(wal, pageSizeHint) {
	if (!wal || wal.length < 32) return null;
	const view = new DataView(wal.buffer, wal.byteOffset, wal.byteLength);
	const magic = view.getUint32(0);
	if (magic !== WAL_MAGIC_LE && magic !== WAL_MAGIC_BE) return null;
	const bigEndian = magic === WAL_MAGIC_BE;
	const pageSize = view.getUint32(8) || pageSizeHint;
	const salt1 = view.getUint32(16);
	const salt2 = view.getUint32(20);

	// Cumulative checksum over 32-bit words, in the byte order the magic
	// names. A frame is valid only if its checksum continues the chain.
	let s0 = 0;
	let s1 = 0;
	const sum = (at, len) => {
		for (let i = at; i < at + len; i += 8) {
			const a = view.getUint32(i, !bigEndian);
			const b = view.getUint32(i + 4, !bigEndian);
			s0 = (s0 + a + s1) >>> 0;
			s1 = (s1 + b + s0) >>> 0;
		}
	};
	sum(0, 24);
	if (s0 !== view.getUint32(24) || s1 !== view.getUint32(28)) return null;

	const committed = new Map();
	let pending = new Map();
	const frameSize = 24 + pageSize;
	for (let at = 32; at + frameSize <= wal.length; at += frameSize) {
		if (view.getUint32(at + 8) !== salt1 || view.getUint32(at + 12) !== salt2) break;
		sum(at, 8);
		sum(at + 24, pageSize);
		if (s0 !== view.getUint32(at + 16) || s1 !== view.getUint32(at + 20)) break;
		pending.set(view.getUint32(at), wal.subarray(at + 24, at + 24 + pageSize));
		if (view.getUint32(at + 4) !== 0) {
			// A commit frame: everything since the last one is now real.
			for (const [n, page] of pending) committed.set(n, page);
			pending = new Map();
		}
	}
	return committed.size ? committed : null;
}

/** Column names (and which one is the rowid alias) from a CREATE TABLE. */
export function parseColumns(sql) {
	const open = sql.indexOf("(");
	const close = sql.lastIndexOf(")");
	if (open < 0 || close < open) return { names: [], rowidAlias: -1, defaults: [] };
	const body = sql.slice(open + 1, close);

	// Split on top-level commas, skipping ones inside parens or quotes.
	const parts = [];
	let depth = 0;
	let quote = null;
	let start = 0;
	for (let i = 0; i < body.length; i++) {
		const c = body[i];
		if (quote) {
			if (c === quote) quote = null;
		} else if (c === "'" || c === '"' || c === "`") quote = c;
		else if (c === "[") quote = "]";
		else if (c === "(") depth++;
		else if (c === ")") depth--;
		else if (c === "," && depth === 0) {
			parts.push(body.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(body.slice(start));

	const names = [];
	const defaults = [];
	let rowidAlias = -1;
	for (const raw of parts) {
		const def = raw.trim();
		if (/^(constraint|primary\s+key|unique|check|foreign\s+key)\b/i.test(def)) continue;
		const m = def.match(/^("([^"]*)"|\[([^\]]*)\]|`([^`]*)`|'([^']*)'|(\S+))\s*(.*)$/s);
		if (!m) continue;
		const name = m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6];
		const rest = m[7] || "";
		if (/^integer\b/i.test(rest) && /\bprimary\s+key\b/i.test(rest)) rowidAlias = names.length;
		const dflt = rest.match(/\bdefault\s+\(?\s*(-?\d+(?:\.\d+)?)/i);
		defaults.push(dflt ? Number(dflt[1]) : null);
		names.push(name);
	}
	return { names, rowidAlias, defaults };
}

/**
 * Open a database held in memory.
 *
 * @param {Uint8Array} bytes  the main database file
 * @param {{ wal?: Uint8Array }} [opts]  its -wal file, if copied alongside
 */
export function openDatabase(bytes, { wal = null } = {}) {
	if (bytes.length < 100 || new TextDecoder().decode(bytes.subarray(0, 16)) !== HEADER) {
		throw new SqliteError("not a SQLite database");
	}
	const rawSize = uint(bytes, 16, 2);
	const pageSize = rawSize === 1 ? 65536 : rawSize;
	const usable = pageSize - bytes[20];
	const encoding = uint(bytes, 56, 4) || 1;
	const decoder = new TextDecoder(encoding === 2 ? "utf-16le" : encoding === 3 ? "utf-16be" : "utf-8");
	const walPages = readWal(wal, pageSize);
	const fileCount = Math.floor(bytes.length / pageSize);
	let walMax = 0;
	for (const n of walPages?.keys() ?? []) walMax = Math.max(walMax, n);
	const pageCount = Math.max(fileCount, walMax);

	function page(n) {
		if (n < 1 || n > pageCount) throw new SqliteError(`page ${n} is out of range`);
		const fromWal = walPages?.get(n);
		if (fromWal) return fromWal;
		const at = (n - 1) * pageSize;
		if (at + pageSize > bytes.length) throw new SqliteError(`page ${n} is past the end of the file`);
		return bytes.subarray(at, at + pageSize);
	}

	// The payload of a table-leaf cell, following its overflow chain if it
	// has one. Returns the bytes up to `need` (or all of them).
	function payload(p, at, size, need) {
		const maxLocal = usable - 35;
		if (size <= maxLocal) return p.subarray(at, at + size);
		const minLocal = Math.floor(((usable - 12) * 32) / 255) - 23;
		const k = minLocal + ((size - minLocal) % (usable - 4));
		const local = k <= maxLocal ? k : minLocal;
		const want = Math.min(size, need);
		if (want <= local) return p.subarray(at, at + local);
		const out = new Uint8Array(want);
		out.set(p.subarray(at, at + local));
		let filled = local;
		let next = uint(p, at + local, 4);
		let hops = 0;
		while (filled < want && next) {
			if (++hops > pageCount) throw new SqliteError("overflow chain loops");
			const o = page(next);
			const chunk = Math.min(usable - 4, want - filled);
			out.set(o.subarray(4, 4 + chunk), filled);
			filled += chunk;
			next = uint(o, 0, 4);
		}
		return out;
	}

	// Decode the record's columns at `wanted` indices (all if null).
	function decodeRecord(rec, wanted) {
		const [headerSize, hl] = varint(rec, 0);
		const types = [];
		for (let at = hl; at < headerSize; ) {
			const [t, l] = varint(rec, at);
			types.push(t);
			at += l;
		}
		const offsets = new Array(types.length);
		let body = headerSize;
		for (let i = 0; i < types.length; i++) {
			offsets[i] = body;
			body += serialSize(types[i]);
		}
		const idx = wanted ?? types.map((_, i) => i);
		return idx.map((i) => (i < types.length ? readValue(rec, offsets[i], types[i]) : undefined));
	}

	function readValue(rec, at, t) {
		switch (t) {
			case 0:
				return null;
			case 1: {
				const v = rec[at];
				return v > 127 ? v - 256 : v;
			}
			case 2:
			case 3:
			case 4:
			case 5: {
				const n = [0, 0, 2, 3, 4, 6][t];
				const v = uint(rec, at, Math.min(n, 4)) * (n > 4 ? 65536 : 1) + (n > 4 ? uint(rec, at + 4, 2) : 0);
				const max = 2 ** (8 * n);
				return v >= max / 2 ? v - max : v;
			}
			case 6:
				return Number(new DataView(rec.buffer, rec.byteOffset + at, 8).getBigInt64(0));
			case 7:
				return new DataView(rec.buffer, rec.byteOffset + at, 8).getFloat64(0);
			case 8:
				return 0;
			case 9:
				return 1;
			default: {
				if (t < 12) return null;
				const len = serialSize(t);
				const slice = rec.subarray(at, at + len);
				return t % 2 === 0 ? slice : decoder.decode(slice);
			}
		}
	}

	// Most bytes needed to reach the end of column `last`, read off the
	// record header alone, so a scan can skip an overflow chain holding only
	// columns it doesn't want.
	function bytesThrough(head, last) {
		const [headerSize, hl] = varint(head, 0);
		let body = headerSize;
		let i = 0;
		for (let at = hl; at < headerSize && i <= last; i++) {
			const [t, l] = varint(head, at);
			body += serialSize(t);
			at += l;
		}
		return body;
	}

	/** Every (rowid, payload) in a table b-tree, in rowid order. */
	function* scan(root, need) {
		const stack = [root];
		const seen = new Set();
		while (stack.length) {
			const n = stack.pop();
			if (seen.has(n)) throw new SqliteError("b-tree loops");
			seen.add(n);
			const p = page(n);
			const h = n === 1 ? 100 : 0;
			const type = p[h];
			const cells = uint(p, h + 3, 2);
			if (type === 0x05) {
				// Interior: children left to right, then the right-most pointer.
				// Pushed in reverse so they pop in order.
				stack.push(uint(p, h + 8, 4));
				for (let c = cells - 1; c >= 0; c--) stack.push(uint(p, uint(p, h + 12 + c * 2, 2), 4));
			} else if (type === 0x0d) {
				for (let c = 0; c < cells; c++) {
					let at = uint(p, h + 8 + c * 2, 2);
					const [size, l1] = varint(p, at);
					at += l1;
					const [rowid, l2] = varint(p, at);
					at += l2;
					yield [rowid, need(p, at, size)];
				}
			} else {
				throw new SqliteError(`page ${n} isn't a table b-tree page`);
			}
		}
	}

	// The schema, from sqlite_master (always rooted at page 1).
	const schema = new Map();
	for (const [, rec] of scan(1, (p, at, size) => payload(p, at, size, Infinity))) {
		const [type, name, , rootpage, sql] = decodeRecord(rec, null);
		if (type === "table" && rootpage && typeof sql === "string") {
			schema.set(name.toLowerCase(), { name, rootpage, sql, ...parseColumns(sql), withoutRowid: /without\s+rowid\s*$/i.test(sql) });
		}
	}

	function table(name) {
		const t = schema.get(name.toLowerCase());
		if (!t) throw new SqliteError(`no table named ${name}`);
		if (t.withoutRowid) throw new SqliteError(`${name} is a WITHOUT ROWID table`);
		return t;
	}

	return {
		pageSize,
		/** Table names. */
		tables: () => [...schema.values()].map((t) => t.name),
		/** A table's column names, in order. */
		columns: (name) => [...table(name).names],
		/**
		 * Yield each row of `name` as an array of the values of `cols`
		 * (column names; "rowid" for the rowid). A column the table lacks
		 * reads as undefined; one a row predates (added later with ALTER
		 * TABLE) reads as its default.
		 */
		*rows(name, cols) {
			const t = table(name);
			const lower = t.names.map((c) => c.toLowerCase());
			const plan = cols.map((c) => {
				const lc = c.toLowerCase();
				if (lc === "rowid" || lc === "oid" || lc === "_rowid_") return { rowid: true };
				const i = lower.indexOf(lc);
				if (i < 0) return { missing: true };
				return i === t.rowidAlias ? { rowid: true } : { i, dflt: t.defaults[i] };
			});
			const wanted = plan.filter((p) => p.i !== undefined).map((p) => p.i);
			const last = wanted.length ? Math.max(...wanted) : -1;
			const need = (p, at, size) => {
				if (last < 0) return null;
				// Read the record header first (from the local part, or further
				// if it's unusually long) to see how far the wanted columns go.
				let head = payload(p, at, size, 9);
				const [headerSize] = varint(head, 0);
				if (headerSize > head.length) head = payload(p, at, size, headerSize);
				return payload(p, at, size, bytesThrough(head, last));
			};
			for (const [rowid, rec] of scan(t.rootpage, need)) {
				const values = rec ? decodeRecord(rec, wanted) : [];
				let k = 0;
				yield plan.map((p) => {
					if (p.rowid) return rowid;
					if (p.missing) return undefined;
					const v = values[k++];
					return v === undefined ? p.dflt : v;
				});
			}
		},
	};
}

function serialSize(t) {
	if (t < 12) return [0, 1, 2, 3, 4, 6, 8, 8, 0, 0, 0, 0][t];
	return Math.floor((t - 12) / 2);
}
