import { describe, it, expect } from "vitest";
import { pickMimeType, baseType } from "./clips.js";

const recorderSupporting = (...types) => ({ isTypeSupported: (t) => types.includes(t) });

describe("pickMimeType", () => {
	it("prefers MP4 when the browser records it", () => {
		expect(pickMimeType(recorderSupporting("video/webm", "video/mp4"))).toBe("video/mp4");
	});

	it("falls back to WebM", () => {
		expect(pickMimeType(recorderSupporting("video/webm;codecs=vp8", "video/webm"))).toBe("video/webm;codecs=vp8");
	});

	it("is null without MediaRecorder or a supported type", () => {
		expect(pickMimeType(undefined)).toBeNull();
		expect(pickMimeType(recorderSupporting())).toBeNull();
	});
});

describe("baseType", () => {
	it("drops codec parameters", () => {
		expect(baseType("video/mp4;codecs=avc1")).toBe("video/mp4");
		expect(baseType("video/webm")).toBe("video/webm");
	});
});
