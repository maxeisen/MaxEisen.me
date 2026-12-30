import { describe, it, expect } from "vitest";
import { deviceOf, isSafari } from "./device.js";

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

it("knows Safari from browsers that say they're like it", () => {
	const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/";
	expect(isSafari({ userAgent: `${mac}605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15` })).toBe(true);
	expect(isSafari({ userAgent: `${mac}537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36` })).toBe(false);
	expect(isSafari({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0" })).toBe(false);
});
