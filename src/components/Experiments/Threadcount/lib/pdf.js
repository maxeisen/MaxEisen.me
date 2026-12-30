// A PDF whose pages are pictures: the least of the format that holds them.
// One JPEG to a page, edge to edge.

const enc = new TextEncoder();

/** Text as a PDF string: UTF-16 in hex, so any name works. */
const pdfText = (s) => `<FEFF${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("").toUpperCase()}>`;

/**
 * @param {{ jpeg: Uint8Array, width: number, height: number }[]} pages  sizes in pixels
 * @param {{ width: number, height: number, title?: string }} paper  in points, 72 to the inch
 * @returns {Uint8Array}
 */
export function makePdf(pages, { width, height, title = "" }) {
	const parts = [];
	const offsets = []; // of each object, in order
	let at = 0;
	const put = (chunk) => {
		const bytes = typeof chunk === "string" ? enc.encode(chunk) : chunk;
		parts.push(bytes);
		at += bytes.length;
	};
	const object = (dict, stream = null) => {
		offsets.push(at);
		put(`${offsets.length} 0 obj\n${dict}\n`);
		if (stream) {
			put("stream\n");
			put(stream);
			put("\nendstream\n");
		}
		put("endobj\n");
	};
	const first = 4; // 1: catalog, 2: page list, 3: title; then three for each page
	put("%PDF-1.4\n");
	put(Uint8Array.of(0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a)); // says it's binary
	object("<< /Type /Catalog /Pages 2 0 R >>");
	object(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 3} 0 R`).join(" ")}] >>`);
	object(`<< /Title ${pdfText(title)} /Producer (threadcount) >>`);
	pages.forEach((p, i) => {
		const id = first + i * 3;
		const draw = enc.encode(`q ${width} 0 0 ${height} 0 0 cm /P Do Q`);
		object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /P ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
		object(`<< /Length ${draw.length} >>`, draw);
		object(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
	});
	const table = at;
	put(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
	put(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${table}\n%%EOF\n`);
	const out = new Uint8Array(at);
	let to = 0;
	for (const p of parts) {
		out.set(p, to);
		to += p.length;
	}
	return out;
}
