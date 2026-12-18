// How "Ask" shows what a query returned.

/** One row with one column: shown as a single big answer. */
export function isSingleValue(result) {
	return result.rows.length === 1 && result.columns.length === 1;
}

/** A cell as text. is_from_me reads as who sent it; big numbers get commas. */
export function cellText(v, column = "") {
	if (v === null || v === undefined) return "—";
	if (/^(is_)?from_me$/i.test(column) && (v === 0 || v === 1)) return v ? "You" : "Them";
	if (typeof v === "bigint") return v.toLocaleString("en-US");
	if (typeof v === "number") {
		if (Number.isInteger(v)) return Math.abs(v) >= 10_000 ? v.toLocaleString("en-US") : String(v);
		return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
	}
	if (v instanceof Uint8Array) return `(${v.length} bytes)`;
	return String(v);
}
