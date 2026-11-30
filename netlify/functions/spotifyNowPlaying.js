import { getSpotifyAccessToken as getAccessToken } from "./_shared/spotify.js";
import { createJsonResponder, cacheControl } from "./_shared/http.js";

// Browser always revalidates (hard-refresh == normal load); Netlify's edge
// caches for 5s to dedupe concurrent polls (multiple tabs/devices/reloads) so
// we don't fan out to Spotify 6+ times/minute per viewer, staleness ≤ 5s.
const jsonResponse = createJsonResponder(cacheControl.edgeBurst(5));

function shapeTrack(item, playing, extra = {}) {
	if (!item) return { playing: false };
	return {
		playing,
		id: item.id || null,
		track: item.name,
		artist: (item.artists || []).map((a) => a.name).join(", "),
		artistIds: (item.artists || []).map((a) => a.id).filter(Boolean),
		album: item.album?.name || null,
		albumArt: item.album?.images?.[0]?.url || null,
		url: item.external_urls?.spotify || null,
		durationMs: item.duration_ms || null,
		...extra,
	};
}

// The tracks played before the most recent one: distinct, newest first,
// with just enough to list them.
function earlierTracks(items = [], max = 5) {
	const seen = new Set([items[0]?.track?.id]);
	const tracks = [];
	for (const entry of items.slice(1)) {
		const t = entry?.track;
		if (!t || seen.has(t.id)) continue;
		seen.add(t.id);
		tracks.push({
			id: t.id || null,
			track: t.name,
			artist: (t.artists || []).map((a) => a.name).join(", "),
			url: t.external_urls?.spotify || null,
			playedAt: entry.played_at || null,
		});
		if (tracks.length === max) break;
	}
	return tracks;
}

// Pull the artist's primary genre to use as a coarse vibe hint client-side.
async function fetchPrimaryGenre(artistIds, token) {
	if (!artistIds || artistIds.length === 0) return null;
	try {
		const res = await fetch(`https://api.spotify.com/v1/artists/${artistIds[0]}`, {
			headers: { "Authorization": `Bearer ${token}` },
		});
		if (!res.ok) return null;
		const a = await res.json();
		return a.genres?.[0] || null;
	} catch {
		return null;
	}
}

export default async function handler() {
	let token;
	try {
		token = await getAccessToken();
	} catch (err) {
		if (err.code === "not_configured") {
			return jsonResponse({ error: "not_configured" }, 503);
		}
		console.error(err);
		return jsonResponse({ error: "auth_failed" }, 502);
	}

	const nowRes = await fetch(
		"https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode",
		{ headers: { "Authorization": `Bearer ${token}` } }
	);

	if (nowRes.status === 200) {
		const data = await nowRes.json();
		if (data && data.item) {
			const shape = shapeTrack(data.item, !!data.is_playing, {
				progressMs: data.progress_ms || 0,
			});
			shape.genre = await fetchPrimaryGenre(shape.artistIds, token);
			delete shape.artistIds;
			return jsonResponse(shape);
		}
	}

	// 204 No Content (or empty response) — fall back to recently played. A
	// few tracks rather than one: the dashboard lists the ones before the
	// last when its tile has room.
	const recentRes = await fetch(
		"https://api.spotify.com/v1/me/player/recently-played?limit=8",
		{ headers: { "Authorization": `Bearer ${token}` } }
	);
	if (!recentRes.ok) {
		return jsonResponse({ playing: false });
	}
	const recentData = await recentRes.json();
	const item = recentData.items?.[0];
	if (!item) return jsonResponse({ playing: false });
	const shape = shapeTrack(item.track, false, {
		playedAt: item.played_at,
		recent: earlierTracks(recentData.items),
	});
	shape.genre = await fetchPrimaryGenre(shape.artistIds, token);
	delete shape.artistIds;
	return jsonResponse(shape);
}
