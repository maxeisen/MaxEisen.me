import { describe, it, expect } from "vitest";
import { deviceOf } from "./device.js";

describe("deviceOf", () => {
	it("tells a Mac from an iPad that says it's one", () => {
		const userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";
		expect(deviceOf({ userAgent, maxTouchPoints: 0 })).toBe("mac");
		expect(deviceOf({ userAgent, maxTouchPoints: 5 })).toBe("phone");
	});

	it("knows phones, and leaves the rest to a backup", () => {
		expect(deviceOf({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" })).toBe("phone");
		expect(deviceOf({ userAgent: "Mozilla/5.0 (Linux; Android 15)" })).toBe("phone");
		expect(deviceOf({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 10 })).toBe("other");
	});
});
