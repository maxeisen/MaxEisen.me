<!--
    The page every video-read experiment (xrayder, lipray) shares: camera,
    transcript, password and controls, clip log, and an explainer. The
    experiment brings its ClipReader (clipReader.svelte.js), its transcript
    segments, and what's particular to it as snippets.

    Props
      reader        a ClipReader
      title         the experiment's name, the h1
      subtitle      one or two sentences under it: what to do
      description   meta description
      segments      the transcript: [{ text, confidence, title? }] (transcript.js)
      onclear       Clear was pressed (reset segments; the log is handled here)
      clipLengths   seconds the clip-length picker offers
      watching      the badge on the camera while reading ("Reading")
      unsupported   shown when the browser can't record clips
      logDetail     snippet(clip): extra detail for a finished clip in the log
      how           snippet: the "How it works" list and caveat

    The camera is allowed only on the experiment's own path (netlify.toml),
    which is why App.svelte full-loads these pages: a document opened at
    another path keeps that path's camera=() policy.
-->
<script>
    import SiteNav from "../../../lib/ui/SiteNav.svelte";
    import PageHeader from "../../../lib/ui/PageHeader.svelte";
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Tag from "../../../lib/ui/Tag.svelte";
    import { STATUS_TONE } from "./clipReader.svelte.js";
    import { transcriptText, confidenceBand } from "./transcript.js";

    let {
        reader,
        title,
        subtitle,
        description,
        segments,
        onclear,
        clipLengths = [2, 3, 4],
        watching = "Reading",
        logDetail = null,
        how = null,
    } = $props();

    const transcript = $derived(transcriptText(segments));

    // --- unlock -----------------------------------------------------------
    let passwordInput = $state("");
    let unlocking = $state(false);
    let unlockError = $state("");

    async function unlock(e) {
        e.preventDefault();
        if (unlocking || !passwordInput) return;
        unlocking = true;
        unlockError = await reader.unlock(passwordInput);
        if (!unlockError) passwordInput = "";
        unlocking = false;
    }

    // --- camera -------------------------------------------------------------
    let videoEl = $state(null);
    $effect(() => {
        if (videoEl) videoEl.srcObject = reader.stream;
    });

    // --- transcript actions ---------------------------------------------------
    let copied = $state(false);
    async function copyTranscript() {
        try {
            await navigator.clipboard.writeText(transcript);
            copied = true;
            setTimeout(() => (copied = false), 1500);
        } catch { /* clipboard blocked; the text is selectable */ }
    }

    function clear() {
        onclear();
        reader.clearLog();
    }

    const inputId = `${Math.random().toString(36).slice(2, 9)}-password`;
</script>

<svelte:head>
    <title>{title} — Experiments — Max Eisen</title>
    <meta name="description" content={description} />
    <meta name="robots" content="noindex" />
</svelte:head>

<SiteNav />

<main class="reader-page">
    <p class="crumb"><a href="/experiments">← Experiments</a></p>
    <PageHeader kicker="Experiment" {title} {subtitle} />

    <div class="layout">
        <section class="stage surface" aria-label="Camera">
            {#if reader.stream}
                <!-- svelte-ignore a11y_media_has_caption -->
                <video bind:this={videoEl} autoplay playsinline muted></video>
                {#if reader.reading}<span class="rec" aria-live="polite">{watching}</span>{/if}
            {:else}
                <div class="placeholder">
                    <p>The camera is off.</p>
                    <Button onclick={reader.startCamera}>Turn on camera</Button>
                    {#if reader.cameraError}<p class="error" role="alert">{reader.cameraError}</p>{/if}
                </div>
            {/if}
        </section>

        <div class="side">
            <Card title="Transcript">
                {#snippet aside()}
                    {#if reader.readMs}<span class="num">~{(reader.readMs / 1000).toFixed(1)} s per read</span>{/if}
                {/snippet}
                <p class="transcript" aria-live="polite">
                    {#if segments.length}
                        {#each segments as seg, i (i)}<span class="seg {confidenceBand(seg.confidence)}" title={seg.title ?? `Confidence ${Math.round(seg.confidence * 100)}%`}>{seg.text}</span>{/each}<span class="caret" class:on={reader.reading} aria-hidden="true"></span>
                    {:else}
                        <span class="empty">{reader.reading ? "Watching…" : "Nothing read yet."}</span>
                    {/if}
                </p>
                <div class="legend">
                    <span><i class="seg high"></i>sure</span>
                    <span><i class="seg mid"></i>maybe</span>
                    <span><i class="seg low"></i>guess</span>
                </div>
                <div class="row-actions">
                    <Button variant="ghost" onclick={copyTranscript} disabled={!transcript}>{copied ? "Copied" : "Copy"}</Button>
                    <Button variant="ghost" onclick={clear} disabled={!segments.length}>Clear</Button>
                </div>
            </Card>

            <Card title="Controls">
                {#if !reader.password}
                    <form class="unlock" onsubmit={unlock}>
                        <p class="hint">Each clip is sent to OpenAI and billed to this site, so reading needs a password.</p>
                        <label for={inputId}>Password</label>
                        <div class="inline">
                            <input id={inputId} type="password" autocomplete="off" bind:value={passwordInput} disabled={unlocking} />
                            <Button type="submit" disabled={unlocking || !passwordInput}>{unlocking ? "Checking…" : "Unlock"}</Button>
                        </div>
                        {#if unlockError}<p class="error" role="alert">{unlockError}</p>{/if}
                    </form>
                {:else if !reader.mimeType}
                    <p class="error">This browser can't record video clips, so {title} can't run here. Try a recent Chrome or Safari.</p>
                {:else}
                    <div class="controls">
                        <label class="picker">
                            Clip length
                            <select bind:value={reader.clipSeconds} disabled={reader.reading}>
                                {#each clipLengths as s (s)}<option value={s}>{s} s</option>{/each}
                            </select>
                        </label>
                        <!-- Applies to each clip as it's sent, so it can change mid-session to compare. -->
                        <label class="picker">
                            Effort
                            <select bind:value={reader.effort}>
                                {#each reader.allowedEfforts as e (e.value)}<option value={e.value}>{e.label}</option>{/each}
                            </select>
                        </label>
                        <p class="hint">Higher effort reads more carefully but takes longer (30 s+ per clip at high) and costs more.</p>
                        <div class="inline">
                            {#if reader.reading}
                                <Button onclick={reader.stopReading}>Stop</Button>
                            {:else}
                                <Button onclick={reader.startReading} disabled={!reader.stream}>Start reading</Button>
                            {/if}
                            {#if reader.stream}<Button variant="ghost" onclick={reader.stopCamera}>Camera off</Button>{/if}
                        </div>
                        {#if !reader.stream}<p class="hint">Turn the camera on first.</p>{/if}
                        {#if reader.paused && !reader.notice}<p class="hint" role="status">{title} is switched off for now.</p>{/if}
                        {#if reader.clipsLeft !== null}<p class="hint num">{reader.clipsLeft} clip{reader.clipsLeft === 1 ? "" : "s"} left today (shared by everyone).</p>{/if}
                        {#if reader.notice}<p class="hint" role="status">{reader.notice}</p>{/if}
                        <button type="button" class="link" onclick={reader.lock}>Forget password</button>
                    </div>
                {/if}
            </Card>
        </div>
    </div>

    {#if reader.log.length}
        <Card title="Clips" class="log-card">
            <ol class="log">
                {#each reader.log as clip (clip.n)}
                    <li>
                        <span class="n num">#{clip.n}</span>
                        <Tag tone={STATUS_TONE[clip.status]}>{clip.status}</Tag>
                        <span class="detail">
                            {#if clip.status === "done"}
                                {@render logDetail?.(clip)}
                                <span class="meta num">{Math.round((clip.confidence ?? 0) * 100)}% · {(clip.ms / 1000).toFixed(1)} s{clip.effort ? ` · ${clip.effort}` : ""}{clip.tokens ? ` · ${clip.tokens.toLocaleString()} tokens` : ""}{clip.viewpoint ? ` · seen from ${clip.viewpoint}` : ""}</span>
                            {/if}
                            {#if clip.note}<span class="note">{clip.note}</span>{/if}
                        </span>
                    </li>
                {/each}
            </ol>
        </Card>
    {/if}

    {#if how}
        <Card title="How it works">
            {@render how()}
        </Card>
    {/if}
</main>

<style>
    .reader-page {
        max-width: var(--page-max, 1120px);
        margin: 0 auto;
        padding: var(--space-6) var(--page-gutter) var(--space-8);
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
    }
    .reader-page :global(.page-header) { margin-bottom: 0; }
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
        /* Mirrored like a selfie view so moving feels natural; the recording
           itself isn't mirrored. */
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
    /* Spaces and newlines in the reading matter; the template's own
       whitespace between tags doesn't, so only the read text keeps it. */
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
    .picker { display: flex; align-items: center; gap: var(--space-3); }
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
    /* For the experiment's logDetail snippet. */
    .detail :global(code) { font-family: var(--font-mono); color: var(--text-strong); overflow-wrap: anywhere; }
    .detail :global(.sub) { flex-basis: 100%; font-family: var(--font-mono); font-size: var(--font-2xs); color: var(--text-3); overflow-wrap: anywhere; }
    .meta { color: var(--text-3); }
    .note { flex-basis: 100%; color: var(--text-2); }

    /* For the how snippet. */
    .reader-page :global(.how) { margin: 0; padding-left: 1.2em; display: flex; flex-direction: column; gap: var(--space-2); font-size: var(--font-sm); color: var(--text); max-width: 72ch; }
    .reader-page :global(.caveat) { margin: var(--space-4) 0 0; max-width: 72ch; font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }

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
