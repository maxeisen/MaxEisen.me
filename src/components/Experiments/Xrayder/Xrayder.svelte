<!--
    /experiments/xrayder — hold a phone up to the webcam, screen facing away,
    and type. GPT-6.3 Astra watches the back of the phone and the hands
    around it and guesses what's being typed.

    Astra has no Realtime endpoint, so this isn't a live stream: the page
    records back-to-back clips (lib/clips.js), posts each one to the xrayder
    function, and adds the reading to the transcript (lib/transcript.js).
    A read takes far longer than the clip it reads (30 s+ at high effort),
    longer than a function may run, so each read is two steps: a POST starts
    it in OpenAI's background mode, then the page polls until it's done. Up to
    MAX_IN_FLIGHT reads run at once and their results are applied in clip
    order. Each read's context is the transcript as it stood when the
    clip was sent, so it can lag a clip or two behind. If reads still fall
    behind, the oldest waiting clip is dropped (logged as skipped) so the
    page stays close to live rather than drifting further back.

    The page is open to anyone; reading needs a password, because every clip
    is billed to the site's OpenAI key. The server also holds each password
    to an effort ceiling, caps clips per day, rate-limits per IP and has an
    off switch (netlify/functions/xrayder.js); this page only reports those. The camera is allowed for this path
    only (netlify.toml), which is why App.svelte full-loads it: a document
    opened at another path keeps that path's camera=() policy.
-->
<script>
    import { onDestroy, onMount } from "svelte";
    import SiteNav from "../../../lib/ui/SiteNav.svelte";
    import PageHeader from "../../../lib/ui/PageHeader.svelte";
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Tag from "../../../lib/ui/Tag.svelte";
    import { pickMimeType, baseType, recordClip } from "./lib/clips.js";
    import { applyReading, transcriptText, confidenceBand } from "./lib/transcript.js";

    const ENDPOINT = "/.netlify/functions/xrayder";
    const CHECK_ENDPOINT = "/.netlify/functions/xrayder-check";
    const STORAGE_KEY = "xrayderPassword";
    // A session's spend cap: at 3 s a clip this is about three minutes.
    const MAX_CLIPS = 60;
    // Stop after this many failed reads in a row rather than keep paying for them.
    const MAX_FAILURES = 3;
    // Reads at once, and clips allowed to wait for one before the oldest is dropped.
    // At high effort a read takes 30 s+; 12 at once keeps up with 3 s clips.
    const MAX_IN_FLIGHT = 12;
    const MAX_WAITING = 2;
    // How often to check on a read, and when to give up on one.
    // 3 s keeps 12 reads under xrayder-check's per-IP limit.
    const POLL_MS = 3000;
    const READ_TIMEOUT_MS = 5 * 60_000;
    const EFFORTS = [
        { value: "low", label: "Low (fastest)" },
        { value: "medium", label: "Medium" },
        { value: "high", label: "High (most careful)" },
    ];

    // --- access --------------------------------------------------------
    let password = $state(readSaved());
    let passwordInput = $state("");
    let unlocking = $state(false);
    let unlockError = $state("");
    // From the server's password check: the highest effort this password
    // may use, clips left today, and whether reads are switched off.
    let maxEffort = $state("high");
    let clipsLeft = $state(null);
    let paused = $state(false);

    function readSaved() {
        try { return sessionStorage.getItem(STORAGE_KEY); } catch { return null; }
    }

    /** Ask the server what this password allows. Returns the HTTP status. */
    async function checkAccess(pw) {
        const res = await fetch(ENDPOINT, { headers: { "x-xrayder-password": pw } });
        if (res.ok) {
            const data = await res.json().catch(() => ({}));
            maxEffort = data.maxEffort || "medium";
            clipsLeft = data.clipsLeft ?? null;
            paused = Boolean(data.paused);
        }
        return res.status;
    }

    async function unlock(e) {
        e.preventDefault();
        if (unlocking || !passwordInput) return;
        unlocking = true;
        unlockError = "";
        try {
            const status = await checkAccess(passwordInput);
            if (status === 401) { unlockError = "Wrong password."; return; }
            if (status === 429) { unlockError = "Too many tries. Wait a minute and try again."; return; }
            if (status !== 200) { unlockError = "Service unavailable. Try again later."; return; }
            try { sessionStorage.setItem(STORAGE_KEY, passwordInput); } catch {}
            password = passwordInput;
            passwordInput = "";
        } catch {
            unlockError = "Network error. Try again.";
        } finally {
            unlocking = false;
        }
    }

    // A password saved from an earlier visit: refresh what it allows (and
    // drop it if it's no longer accepted).
    onMount(() => {
        if (!password) return;
        checkAccess(password).then((status) => { if (status === 401) lock(); }).catch(() => {});
    });

    function lock() {
        stopReading();
        try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
        password = null;
    }

    // --- camera ---------------------------------------------------------
    let videoEl = $state(null);
    let stream = $state(null);
    let cameraError = $state("");
    const mimeType = typeof window !== "undefined" ? pickMimeType() : null;

    async function startCamera() {
        cameraError = "";
        if (!navigator.mediaDevices?.getUserMedia) {
            cameraError = "This browser can't open a camera.";
            return;
        }
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
            });
        } catch (err) {
            cameraError = err?.name === "NotAllowedError"
                ? "Camera access was blocked. Allow it in the browser's site settings and try again."
                : err?.name === "NotFoundError"
                    ? "No camera found."
                    : "Couldn't open the camera.";
        }
    }

    function stopCamera() {
        stopReading();
        stream?.getTracks().forEach((t) => t.stop());
        stream = null;
    }

    $effect(() => {
        if (videoEl) videoEl.srcObject = stream;
    });

    // --- reading ---------------------------------------------------------
    let clipSeconds = $state(3);
    let reading = $state(false);
    let segments = $state([]);
    let log = $state([]); // newest first
    let notice = $state("");
    let controller = null;
    let waiting = [];         // clips recorded but not yet sent
    let inFlight = 0;
    let results = new Map();  // clip n → reading (null for a clip with none)
    let nextToApply = 1;      // the clip whose result goes into the transcript next
    let failures = 0;
    let clipNumber = 0;
    let effort = $state("high");
    const allowedEfforts = $derived(EFFORTS.slice(0, EFFORTS.findIndex((e) => e.value === maxEffort) + 1));
    // Hold the selection to what this password allows (the server does too).
    $effect(() => {
        if (!allowedEfforts.some((e) => e.value === effort)) effort = maxEffort;
    });
    let destroyed = false;

    const transcript = $derived(transcriptText(segments));
    const readMs = $derived.by(() => {
        const done = log.filter((c) => c.status === "done" && c.ms);
        return done.length ? Math.round(done.reduce((s, c) => s + c.ms, 0) / done.length) : null;
    });

    function addLog(entry) {
        log = [entry, ...log].slice(0, 40);
        return log[0];
    }

    async function startReading() {
        if (!stream || !mimeType || reading) return;
        reading = true;
        notice = "";
        failures = 0;
        controller = new AbortController();
        const { signal } = controller;
        // No reset of results/nextToApply: clip numbers keep counting across
        // sessions and every clip settles, so reads still in flight from the
        // last session land in order ahead of this one's.

        let recorded = 0;
        while (!signal.aborted && recorded < MAX_CLIPS) {
            const entry = addLog({ n: ++clipNumber, status: "recording" });
            let blob;
            try {
                blob = await recordClip(stream, clipSeconds * 1000, mimeType, signal);
            } catch {
                settle(entry, "error", "Recording failed.");
                break;
            }
            recorded++;
            // A clip cut short by Stop is too short to be worth reading.
            if (signal.aborted) { settle(entry, "skipped", "Stopped."); break; }
            enqueue(entry, blob);
        }
        if (recorded >= MAX_CLIPS) notice = `Stopped after ${MAX_CLIPS} clips to cap the cost. Start again to keep going.`;
        reading = false;
    }

    // Reads already sent are left to finish and still land in the transcript.
    function stopReading() {
        controller?.abort();
        controller = null;
        for (const job of waiting) settle(job.entry, "skipped", "Stopped.");
        waiting = [];
    }

    /** Mark a clip finished with no reading, so later clips aren't held up behind it. */
    function settle(entry, status, note) {
        entry.status = status;
        entry.note = note;
        results.set(entry.n, null);
        applyInOrder();
    }

    function applyInOrder() {
        while (results.has(nextToApply)) {
            const reading = results.get(nextToApply);
            results.delete(nextToApply);
            if (reading) segments = applyReading(segments, reading);
            nextToApply++;
        }
    }

    function enqueue(entry, blob) {
        entry.status = "queued";
        waiting.push({ entry, blob, seconds: clipSeconds, effort });
        while (waiting.length > MAX_WAITING) {
            settle(waiting.shift().entry, "skipped", "Skipped: reads fell behind, so the oldest waiting clip was dropped.");
        }
        pump();
    }

    function pump() {
        while (inFlight < MAX_IN_FLIGHT && waiting.length) {
            const job = waiting.shift();
            inFlight++;
            read(job).finally(() => {
                inFlight--;
                pump();
            });
        }
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    /** Refusals that end the session; anything else is one failed read. */
    function fatal(entry, res, data) {
        const end = (note, message) => {
            settle(entry, "error", note);
            if (message) notice = message;
            stopReading();
            return true;
        };
        if (res.status === 401) { settle(entry, "error", "Password no longer accepted."); lock(); return true; }
        if (res.status === 429 && data?.error === "daily_limit") {
            clipsLeft = 0;
            return end("Daily limit reached.", "Today's clip budget is used up. It resets at midnight UTC.");
        }
        // Netlify's per-IP rate limit answers before the function runs, so no JSON body.
        if (res.status === 429) return end("Rate limited.", "Too many requests too quickly. Wait a minute, then start again.");
        if (res.status === 503 && data?.error === "paused") {
            paused = true;
            return end("Paused.", "xrayder is switched off for now.");
        }
        if (res.status === 503) return end("The model isn't configured on this deploy.");
        return false;
    }

    async function read({ entry, blob, seconds, effort }) {
        entry.status = "reading";
        entry.effort = effort;
        const started = Date.now();
        try {
            const res = await fetch(ENDPOINT, {
                method: "POST",
                headers: {
                    "Content-Type": baseType(mimeType),
                    "x-xrayder-password": password ?? "",
                    "x-xrayder-context": encodeURIComponent(transcript.slice(-200)),
                    "x-xrayder-seconds": String(seconds),
                    "x-xrayder-effort": effort,
                },
                body: blob,
            });
            const begun = await res.json().catch(() => ({}));
            if (fatal(entry, res, begun)) return;
            if (typeof begun.clipsLeft === "number") clipsLeft = begun.clipsLeft;
            if (!res.ok) throw new Error(begun?.detail || begun?.error || `HTTP ${res.status}`);

            const query = new URLSearchParams({ id: begun.id, file: begun.file });
            let data;
            while (true) {
                if (destroyed) return;
                if (Date.now() - started > READ_TIMEOUT_MS) throw new Error("Gave up after 5 minutes.");
                await sleep(POLL_MS);
                const check = await fetch(`${CHECK_ENDPOINT}?${query}`, { headers: { "x-xrayder-password": password ?? "" } });
                data = await check.json().catch(() => ({}));
                if (fatal(entry, check, data)) return;
                if (!check.ok) throw new Error(data?.detail || data?.error || `HTTP ${check.status}`);
                if (data.status === "done") break;
            }

            failures = 0;
            Object.assign(entry, {
                status: "done",
                ms: Date.now() - started,
                tokens: data.tokens,
                taps: data.taps,
                viewpoint: data.viewpoint,
                text: data.text,
                backspaces: data.backspaces,
                confidence: data.confidence,
                typing: data.typing,
                note: data.observation,
            });
            results.set(entry.n, data);
            applyInOrder();
        } catch (err) {
            settle(entry, "error", err?.message || "Read failed.");
            if (++failures >= MAX_FAILURES) {
                notice = `Stopped after ${MAX_FAILURES} failed reads in a row.`;
                stopReading();
            }
        }
    }

    function clearTranscript() {
        segments = [];
        log = log.filter((c) => c.status === "recording" || c.status === "reading" || c.status === "queued");
    }

    let copied = $state(false);
    async function copyTranscript() {
        try {
            await navigator.clipboard.writeText(transcript);
            copied = true;
            setTimeout(() => (copied = false), 1500);
        } catch { /* clipboard blocked; the text is selectable */ }
    }

    onDestroy(() => {
        destroyed = true;
        stopReading();
        stream?.getTracks().forEach((t) => t.stop());
    });

    const STATUS_TONE = { done: "good", reading: "info", queued: "neutral", recording: "accent", skipped: "warn", error: "bad" };
</script>

<svelte:head>
    <title>xrayder — Experiments — Max Eisen</title>
    <meta name="description" content="Can GPT-6.3 Astra tell what you're typing on a phone from a webcam view of its back? An experiment." />
    <meta name="robots" content="noindex" />
</svelte:head>

<SiteNav />

<main class="xrayder-page">
    <p class="crumb"><a href="/experiments">← Experiments</a></p>
    <PageHeader
        kicker="Experiment"
        title="xrayder"
        subtitle="Hold your phone up to the webcam at an angle where it can't see the screen (from above, or from one side) and type. GPT-6.3 Astra watches your thumbs and the phone and works out which keys you pressed."
    />

    <div class="layout">
        <section class="stage surface" aria-label="Camera">
            {#if stream}
                <!-- svelte-ignore a11y_media_has_caption -->
                <video bind:this={videoEl} autoplay playsinline muted></video>
                {#if reading}<span class="rec" aria-live="polite">Reading</span>{/if}
            {:else}
                <div class="placeholder">
                    <p>The camera is off.</p>
                    <Button onclick={startCamera}>Turn on camera</Button>
                    {#if cameraError}<p class="error" role="alert">{cameraError}</p>{/if}
                </div>
            {/if}
        </section>

        <div class="side">
            <Card title="Transcript">
                {#snippet aside()}
                    {#if readMs}<span class="num">~{(readMs / 1000).toFixed(1)} s per read</span>{/if}
                {/snippet}
                <p class="transcript" aria-live="polite">
                    {#if segments.length}
                        {#each segments as seg, i (i)}<span class="seg {confidenceBand(seg.confidence)}" title="Confidence {Math.round(seg.confidence * 100)}%">{seg.text}</span>{/each}<span class="caret" class:on={reading} aria-hidden="true"></span>
                    {:else}
                        <span class="empty">{reading ? "Watching…" : "Nothing read yet."}</span>
                    {/if}
                </p>
                <div class="legend">
                    <span><i class="seg high"></i>sure</span>
                    <span><i class="seg mid"></i>maybe</span>
                    <span><i class="seg low"></i>guess</span>
                </div>
                <div class="row-actions">
                    <Button variant="ghost" onclick={copyTranscript} disabled={!transcript}>{copied ? "Copied" : "Copy"}</Button>
                    <Button variant="ghost" onclick={clearTranscript} disabled={!segments.length}>Clear</Button>
                </div>
            </Card>

            <Card title="Controls">
                {#if !password}
                    <form class="unlock" onsubmit={unlock}>
                        <p class="hint">Each clip is sent to OpenAI and billed to this site, so reading needs a password.</p>
                        <label for="xrayder-password">Password</label>
                        <div class="inline">
                            <input id="xrayder-password" type="password" autocomplete="off" bind:value={passwordInput} disabled={unlocking} />
                            <Button type="submit" disabled={unlocking || !passwordInput}>{unlocking ? "Checking…" : "Unlock"}</Button>
                        </div>
                        {#if unlockError}<p class="error" role="alert">{unlockError}</p>{/if}
                    </form>
                {:else if !mimeType}
                    <p class="error">This browser can't record video clips, so xrayder can't run here. Try a recent Chrome or Safari.</p>
                {:else}
                    <div class="controls">
                        <label class="clip-len">
                            Clip length
                            <select bind:value={clipSeconds} disabled={reading}>
                                <option value={2}>2 s</option>
                                <option value={3}>3 s</option>
                                <option value={4}>4 s</option>
                            </select>
                        </label>
                        <!-- Applies to each clip as it's sent, so it can change mid-session to compare. -->
                        <label class="clip-len">
                            Effort
                            <select bind:value={effort}>
                                {#each allowedEfforts as e (e.value)}<option value={e.value}>{e.label}</option>{/each}
                            </select>
                        </label>
                        <p class="hint">Higher effort reads more carefully but takes longer (30 s+ per clip at high) and costs more.</p>
                        <div class="inline">
                            {#if reading}
                                <Button onclick={stopReading}>Stop</Button>
                            {:else}
                                <Button onclick={startReading} disabled={!stream}>Start reading</Button>
                            {/if}
                            {#if stream}<Button variant="ghost" onclick={stopCamera}>Camera off</Button>{/if}
                        </div>
                        {#if !stream}<p class="hint">Turn the camera on first.</p>{/if}
                        {#if paused && !notice}<p class="hint" role="status">xrayder is switched off for now.</p>{/if}
                        {#if clipsLeft !== null}<p class="hint num">{clipsLeft} clip{clipsLeft === 1 ? "" : "s"} left today (shared by everyone).</p>{/if}
                        {#if notice}<p class="hint" role="status">{notice}</p>{/if}
                        <button type="button" class="link" onclick={lock}>Forget password</button>
                    </div>
                {/if}
            </Card>
        </div>
    </div>

    {#if log.length}
        <Card title="Clips" class="log-card">
            <ol class="log">
                {#each log as clip (clip.n)}
                    <li>
                        <span class="n num">#{clip.n}</span>
                        <Tag tone={STATUS_TONE[clip.status]}>{clip.status}</Tag>
                        <span class="detail">
                            {#if clip.status === "done"}
                                <code>{clip.backspaces ? `⌫×${clip.backspaces} ` : ""}{clip.text ? JSON.stringify(clip.text) : "—"}</code>
                                <span class="meta num">{Math.round((clip.confidence ?? 0) * 100)}% · {(clip.ms / 1000).toFixed(1)} s{clip.effort ? ` · ${clip.effort}` : ""}{clip.tokens ? ` · ${clip.tokens.toLocaleString()} tokens` : ""}{clip.viewpoint ? ` · seen from ${clip.viewpoint}` : ""}</span>
                                {#if clip.taps?.length}<span class="taps" title="Likely keys for each tap, in order">{clip.taps.join(" · ")}</span>{/if}
                            {/if}
                            {#if clip.note}<span class="note">{clip.note}</span>{/if}
                        </span>
                    </li>
                {/each}
            </ol>
        </Card>
    {/if}

    <Card title="How it works">
        <ol class="how">
            <li>Your browser records the webcam in short clips (2–4 s), back to back. Nothing is recorded until you press Start reading.</li>
            <li>Each clip goes to a Netlify function, which uploads it to OpenAI and asks GPT-6.3 Astra what was typed in it, along with the transcript so far. The clip is deleted from OpenAI as soon as the answer comes back.</li>
            <li>Astra works out the viewing angle, then finds each tap and lists the keys it could have hit from where the thumb landed, picking one. The text is built from those picks, so it can only say what the taps allow, not substitute a likely word. The transcript shades each stretch by Astra's confidence; the clip log shows every tap's candidates and pick.</li>
        </ol>
        <p class="caveat">
            This is a hard side-channel problem and the readings are often wrong. Every tap is shown with its candidate keys and every stretch of text with Astra's confidence: faded and dotted text is a guess, not a reading. It isn't live: Astra has no Realtime API and reads at high reasoning effort, so text appears several seconds after you type it.
        </p>
    </Card>
</main>

<style>
    .xrayder-page {
        max-width: var(--page-max, 1120px);
        margin: 0 auto;
        padding: var(--space-6) var(--page-gutter) var(--space-8);
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
    }
    .xrayder-page :global(.page-header) { margin-bottom: 0; }
    .crumb { margin: 0; font-size: var(--font-xs); }
    .crumb a { color: var(--text-2); }
    .crumb a:hover { color: var(--text-strong); }

    .layout {
        display: grid;
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
        gap: var(--space-5);
        align-items: start;
    }
    .side { display: flex; flex-direction: column; gap: var(--space-5); min-width: 0; }

    /* --- camera --- */
    .stage {
        position: relative;
        aspect-ratio: 16 / 9;
        border-radius: var(--radius-lg);
        overflow: hidden;
        background: var(--surface-2);
    }
    video {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
        /* Mirrored like a selfie view so moving the phone feels natural; the
           recording itself isn't mirrored. */
        transform: scaleX(-1);
    }
    .placeholder {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-3);
        padding: var(--space-4);
        text-align: center;
        color: var(--text-2);
        font-size: var(--font-sm);
    }
    .placeholder p { margin: 0; }
    .rec {
        position: absolute;
        top: var(--space-3);
        left: var(--space-3);
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 2px 10px;
        border-radius: var(--radius-pill);
        background: var(--scrim);
        color: #fff;
        font-size: var(--font-2xs);
        font-weight: var(--weight-medium);
    }
    .rec::before {
        content: "";
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--tone-bad);
        animation: pulse 1.2s ease-in-out infinite;
    }

    /* --- transcript --- */
    .transcript {
        min-height: 6.5em;
        margin: 0;
        font-family: var(--font-mono);
        font-size: var(--font-lg);
        line-height: 1.5;
        color: var(--text-strong);
        overflow-wrap: anywhere;
    }
    /* Typed spaces and newlines matter; the template's own whitespace
       between tags doesn't, so only the typed text keeps it. */
    .transcript .seg { white-space: pre-wrap; }
    .seg.high { color: var(--text-strong); }
    .seg.mid { color: var(--text-2); }
    .seg.low { color: var(--text-3); text-decoration: underline dotted; text-underline-offset: 3px; }
    .empty { color: var(--text-3); font-family: var(--font-sans); font-size: var(--font-sm); }
    .caret {
        display: inline-block;
        width: 2px;
        height: 1.1em;
        margin-left: 1px;
        vertical-align: text-bottom;
        background: var(--accent);
        opacity: 0;
    }
    .caret.on { animation: blink 1s steps(1) infinite; }

    .legend {
        display: flex;
        gap: var(--space-4);
        margin-top: var(--space-3);
        font-size: var(--font-2xs);
        color: var(--text-3);
    }
    .legend span { display: inline-flex; align-items: center; gap: 6px; }
    .legend i { width: 14px; height: 0; border-top: 2px solid currentColor; }
    .legend i.high { color: var(--text-strong); }
    .legend i.mid { color: var(--text-2); }
    .legend i.low { color: var(--text-3); border-top-style: dotted; }

    .row-actions { display: flex; gap: var(--space-2); margin-top: var(--space-4); }

    /* --- controls --- */
    .unlock, .controls { display: flex; flex-direction: column; gap: var(--space-3); }
    .inline { display: flex; gap: var(--space-2); flex-wrap: wrap; }
    .hint { margin: 0; font-size: var(--font-xs); color: var(--text-2); }
    .error { margin: 0; font-size: var(--font-xs); color: var(--tone-bad); }
    label { font-size: var(--font-xs); font-weight: var(--weight-medium); color: var(--text-2); }
    .clip-len { display: flex; align-items: center; gap: var(--space-3); }
    input, select {
        height: 40px;
        padding: 0 var(--space-3);
        border: 1px solid var(--border-strong);
        border-radius: var(--radius);
        background: var(--bg);
        color: var(--text-strong);
        font: inherit;
        font-size: var(--font-sm);
    }
    input { flex: 1 1 10rem; min-width: 0; }
    input:focus, select:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .link {
        align-self: flex-start;
        padding: 0;
        border: 0;
        background: none;
        color: var(--text-3);
        font: inherit;
        font-size: var(--font-2xs);
        text-decoration: underline;
        cursor: pointer;
    }
    .link:hover { color: var(--text-strong); }

    /* --- clip log --- */
    .log {
        margin: 0;
        padding: 0;
        list-style: none;
        max-height: 22rem;
        overflow-y: auto;
    }
    .log li {
        display: grid;
        grid-template-columns: 3rem auto minmax(0, 1fr);
        gap: var(--space-3);
        align-items: baseline;
        padding: var(--space-2) 0;
        border-top: 1px solid var(--border);
        font-size: var(--font-xs);
    }
    .log li:first-child { border-top: 0; }
    .n { color: var(--text-3); }
    .detail { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3); min-width: 0; }
    .detail code { font-family: var(--font-mono); color: var(--text-strong); overflow-wrap: anywhere; }
    .meta { color: var(--text-3); }
    .note { flex-basis: 100%; color: var(--text-2); }
    .taps { flex-basis: 100%; font-family: var(--font-mono); font-size: var(--font-2xs); color: var(--text-3); overflow-wrap: anywhere; }

    .how { margin: 0; padding-left: 1.2em; display: flex; flex-direction: column; gap: var(--space-2); font-size: var(--font-sm); color: var(--text); max-width: 72ch; }
    .caveat { margin: var(--space-4) 0 0; max-width: 72ch; font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }

    @keyframes blink { 50% { opacity: 1; } }
    @keyframes pulse { 50% { opacity: 0.35; } }

    @media (max-width: 860px) {
        .layout { grid-template-columns: minmax(0, 1fr); }
    }
    @media (max-width: 540px) {
        .log li { grid-template-columns: 2.5rem minmax(0, 1fr); }
        .log li .detail { grid-column: 1 / -1; }
    }
    @media (prefers-reduced-motion: reduce) {
        .caret.on { animation: none; opacity: 1; }
        .rec::before { animation: none; }
    }
</style>
