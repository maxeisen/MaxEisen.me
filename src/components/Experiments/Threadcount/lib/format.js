// How threadcount writes its numbers.

export const int = (n) => Math.round(n).toLocaleString("en-US");

export const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");

export function perDay(n) {
	if (n >= 100) return int(n);
	if (n >= 10) return n.toFixed(0);
	return n.toFixed(1);
}

/** A duration: "45 s", "12 min", "3 h 20 min". */
export function duration(ms) {
	if (ms === null || !Number.isFinite(ms)) return "—";
	const s = Math.round(ms / 1000);
	if (s < 60) return `${s} s`;
	const m = Math.round(s / 60);
	if (m < 60) return `${m} min`;
	const h = Math.floor(m / 60);
	const rest = m % 60;
	return rest ? `${h} h ${rest} min` : `${h} h`;
}

export function date(d) {
	if (d === null || d === undefined) return "—";
	return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function monthYear(d) {
	return new Date(d).toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

/** "Mar 1 – Mar 4, 2025", or with both years when they differ. */
export function dateRange(a, b) {
	const da = new Date(a);
	const db = new Date(b);
	if (da.getFullYear() !== db.getFullYear()) return `${date(da)} – ${date(db)}`;
	const short = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
	return `${short(da)} – ${short(db)}, ${db.getFullYear()}`;
}

export const compact = (n) => (n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1000 ? `${n / 1000}k` : String(n));
