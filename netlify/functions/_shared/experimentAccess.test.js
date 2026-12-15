import { describe, it, expect, afterEach } from "vitest";
import { createAccess, dayKey } from "./experimentAccess.js";

const { roleFor, maxEffortFor, effortFor, dailyLimit, spendClip, clipsLeft, isPaused } = createAccess("xrayder");

function memoryStore(initial = {}) {
	const data = new Map(Object.entries(initial));
	return {
		data,
		get: async (k) => (data.has(k) ? data.get(k) : null),
		set: async (k, v) => { data.set(k, v); },
	};
}

const ENV = ["XRAYDER_PASSWORD", "XRAYDER_OWNER_PASSWORD", "XRAYDER_GUEST_MAX_EFFORT", "XRAYDER_DAILY_CLIPS", "LIPRAY_PASSWORD", "LIPRAY_DAILY_CLIPS"];
afterEach(() => { for (const k of ENV) delete process.env[k]; });

describe("roleFor", () => {
	it("lets nobody in when no password is set", () => {
		expect(roleFor("")).toBeNull();
		expect(roleFor("anything")).toBeNull();
	});

	it("tells the owner from a guest", () => {
		process.env.XRAYDER_PASSWORD = "guest";
		process.env.XRAYDER_OWNER_PASSWORD = "owner";
		expect(roleFor("owner")).toBe("owner");
		expect(roleFor("guest")).toBe("guest");
		expect(roleFor("nope")).toBeNull();
	});
});

describe("effort", () => {
	it("holds guests to medium by default and lets the owner run high", () => {
		expect(maxEffortFor("guest")).toBe("medium");
		expect(maxEffortFor("owner")).toBe("high");
		expect(effortFor("high", "guest")).toBe("medium");
		expect(effortFor("low", "guest")).toBe("low");
		expect(effortFor("high", "owner")).toBe("high");
	});

	it("uses the role's maximum when nothing usable is asked for", () => {
		expect(effortFor("", "guest")).toBe("medium");
		expect(effortFor("max", "owner")).toBe("high");
	});

	it("follows XRAYDER_GUEST_MAX_EFFORT, ignoring a value it doesn't know", () => {
		process.env.XRAYDER_GUEST_MAX_EFFORT = "low";
		expect(effortFor("medium", "guest")).toBe("low");
		process.env.XRAYDER_GUEST_MAX_EFFORT = "ultra";
		expect(maxEffortFor("guest")).toBe("medium");
	});
});

describe("daily budget", () => {
	const day = new Date("2026-12-15T23:59:00Z");

	it("defaults to 200 and follows XRAYDER_DAILY_CLIPS (0 switches reads off)", () => {
		expect(dailyLimit()).toBe(200);
		process.env.XRAYDER_DAILY_CLIPS = "0";
		expect(dailyLimit()).toBe(0);
		process.env.XRAYDER_DAILY_CLIPS = "lots";
		expect(dailyLimit()).toBe(200);
	});

	it("counts per UTC day", () => {
		expect(dayKey(day)).toBe("clips/2026-12-15");
	});

	it("spends up to the limit, then refuses without counting", async () => {
		const store = memoryStore();
		expect(await spendClip(store, 2, day)).toEqual({ ok: true, used: 1, limit: 2 });
		expect(await spendClip(store, 2, day)).toEqual({ ok: true, used: 2, limit: 2 });
		expect(await spendClip(store, 2, day)).toEqual({ ok: false, used: 2, limit: 2 });
		expect(store.data.get("clips/2026-12-15")).toBe("2");
		expect(await clipsLeft(store, 2, day)).toBe(0);
		expect(await clipsLeft(store, 2, new Date("2026-12-16T00:00:00Z"))).toBe(2);
	});

	it("is paused only while the paused key exists", async () => {
		expect(await isPaused(memoryStore())).toBe(false);
		expect(await isPaused(memoryStore({ paused: "1" }))).toBe(true);
	});
});

describe("separate experiments", () => {
	it("read their own passwords and limits", () => {
		const lipray = createAccess("lipray");
		process.env.XRAYDER_PASSWORD = "x";
		process.env.LIPRAY_PASSWORD = "l";
		process.env.LIPRAY_DAILY_CLIPS = "5";
		expect(roleFor("x")).toBe("guest");
		expect(roleFor("l")).toBeNull();
		expect(lipray.roleFor("l")).toBe("guest");
		expect(lipray.roleFor("x")).toBeNull();
		expect(lipray.dailyLimit()).toBe(5);
		expect(dailyLimit()).toBe(200);
	});
});
