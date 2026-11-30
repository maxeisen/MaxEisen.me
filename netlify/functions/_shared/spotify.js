// Spotify access for the functions that read the athlete's listening: the
// /dashboard now-playing widget and the music lines on a Strava caption.
//
// One refresh token, minted by scripts/get_spotify_refresh_token.js with
// user-read-currently-playing and user-read-recently-played.

import { getEnv } from "./env.js";

// Module-scoped. Netlify reuses warm function instances, so this saves a
// token refresh round-trip when a function is hit often.
let cachedToken = null; // { token: string, expiresAt: number }

/**
 * A current access token.
 *
 * @returns {Promise<string>}
 * @throws {Error} with `code: "not_configured"` when the env vars are missing.
 */
export async function getSpotifyAccessToken() {
	if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) {
		return cachedToken.token;
	}
	const clientId = getEnv("SPOTIFY_CLIENT_ID");
	const clientSecret = getEnv("SPOTIFY_CLIENT_SECRET");
	const refreshToken = getEnv("SPOTIFY_REFRESH_TOKEN");
	if (!clientId || !clientSecret || !refreshToken) {
		const err = new Error("Spotify env vars missing");
		err.code = "not_configured";
		throw err;
	}
	const auth = btoa(`${clientId}:${clientSecret}`);
	const res = await fetch("https://accounts.spotify.com/api/token", {
		method: "POST",
		headers: {
			"Authorization": `Basic ${auth}`,
			"Content-Type": "application/x-www-form-urlencoded",
		},
		body: new URLSearchParams({
			grant_type: "refresh_token",
			refresh_token: refreshToken,
		}),
	});
	if (!res.ok) {
		const text = await res.text();
		throw new Error(`Spotify token refresh failed: ${res.status} ${text}`);
	}
	const data = await res.json();
	cachedToken = {
		token: data.access_token,
		expiresAt: Date.now() + data.expires_in * 1000,
	};
	return cachedToken.token;
}

/**
 * The plays logged after a moment, as Spotify's recently-played items.
 *
 * Spotify keeps only the last 50 plays, and only plays of more than about 30
 * seconds, so this reaches back a few hours of listening at most. Podcasts
 * aren't in it.
 *
 * @param {number} afterMs epoch ms.
 * @returns {Promise<object[]|null>} null when Spotify isn't configured.
 */
export async function fetchPlaysAfter(afterMs) {
	let token;
	try {
		token = await getSpotifyAccessToken();
	} catch (err) {
		if (err.code === "not_configured") return null;
		throw err;
	}
	const query = new URLSearchParams({ limit: "50", after: String(Math.floor(afterMs)) });
	const res = await fetch(`https://api.spotify.com/v1/me/player/recently-played?${query}`, {
		headers: { "Authorization": `Bearer ${token}` },
		signal: AbortSignal.timeout(5_000),
	});
	if (!res.ok) throw new Error(`Spotify recently-played failed: ${res.status}`);
	const data = await res.json();
	return Array.isArray(data?.items) ? data.items : [];
}
