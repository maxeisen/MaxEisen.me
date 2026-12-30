<!--
    threadcount's story: you and one person, as a row of cards to swipe
    through (lib/storyCards.js) or play full screen (StoryPlayer), each of which can be shared as a picture
    (lib/shareImage.js).

    When there's enough to play with, there's a quiz too (Quiz).

    A picture leaves out the person's name and anything quoted from a message
    until each is ticked, and is previewed before it goes anywhere.

    Props
      source    { demo: true, now } or { db, wal }: where the words come from
      keys      handle keys of the person
      name      their name, or their number if there's no contact for them
      named     whether `name` is a name (a number is never put in a picture)
      people    [{ i, label }] for the picker; selected, onselect(i)
      now       the page's idea of now
-->
<script>
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import StoryFigure from "./StoryFigure.svelte";
    import StoryPlayer from "./StoryPlayer.svelte";
    import Quiz from "./Quiz.svelte";
    import { storyCards, quizCard } from "./lib/storyCards.js";
    import { drawCard, WIDTH, HEIGHT } from "./lib/shareImage.js";

    let { source, keys, name, named = false, people, selected, onselect, now } = $props();

    // --- the story --------------------------------------------------------------
    let worker = $state.raw(null);
    let story = $state.raw(null);
    let error = $state("");
    let loading = $state(true);
    let asked = 0;
    let rounds = $state.raw([]);
    let player = $state(null);
    let quiz = $state(null);

    $effect(() => {
        const w = new Worker(new URL("./lib/story.worker.js", import.meta.url), { type: "module" });
        w.onmessage = ({ data: msg }) => {
            if (msg.type === "error") {
                error = msg.message;
                loading = false;
            } else if (msg.id !== asked) {
                return; // about someone no longer picked
            } else if (msg.type === "quiz") {
                rounds = msg.rounds;
            } else {
                story = msg.story;
                loading = false;
            }
        };
        w.onerror = () => {
            error = "This browser couldn't put the story together. Try a recent Chrome, Safari or Firefox.";
            loading = false;
        };
        error = "";
        story = null;
        w.postMessage(source.demo ? { type: "demo", now: source.now } : { type: "load", db: source.db, wal: source.wal });
        worker = w;
        return () => w.terminate();
    });

    // A string, so new arrays with the same keys don't ask again.
    const keyList = $derived(keys.join("\n"));
    $effect(() => {
        if (!worker) return;
        loading = true;
        story = null; // never one person's story under another's name
        rounds = [];
        worker.postMessage({ type: "story", id: ++asked, keys: keyList.split("\n"), now });
        askQuiz();
    });
    function askQuiz() {
        worker.postMessage({ type: "quiz", id: asked, keys: keyList.split("\n") });
    }

    const cards = $derived(story ? storyCards(story, { name, now }) : []);

    // --- moving through it --------------------------------------------------------
    let track = $state(null);
    let atStart = $state(true);
    let atEnd = $state(false);

    function measure() {
        if (!track) return;
        atStart = track.scrollLeft < 8;
        atEnd = track.scrollLeft + track.clientWidth > track.scrollWidth - 8;
    }
    function move(by) {
        const step = track.firstElementChild.getBoundingClientRect().width + 16;
        const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        track.scrollBy({ left: by * step, behavior: smooth ? "smooth" : "auto" });
    }
    // A new story starts from its first card.
    $effect(() => {
        if (!cards.length || !track) return;
        track.scrollLeft = 0;
        measure();
    });

    // --- sharing --------------------------------------------------------------------
    let dialog = $state(null);
    let canvas = $state(null);
    let sharing = $state(null); // the id of the card being shared
    let quizResult = $state.raw(null); // { score, rounds }, while sharing "quiz"
    let showName = $state(false);
    let showWords = $state(false);
    let picture = $state.raw(null); // File
    let shareError = $state("");

    const shared = $derived(sharing === "quiz" ? quizCard(quizResult.score, quizResult.rounds) : sharing && story ? storyCards(story, { name: showName && named ? name : null, now }).find((c) => c.id === sharing) : null);
    const hasWords = $derived(!!(shared?.quote || shared?.chips));
    const canShare = $derived(!!picture && !!navigator.canShare?.({ files: [picture] }));

    function openShare(id) {
        showName = false;
        showWords = false;
        shareError = "";
        sharing = id;
        dialog.showModal();
    }

    // Drawn ahead of the click: browsers only let a share follow one directly.
    $effect(() => {
        if (!shared || !canvas) return;
        const card = shared;
        const opts = { words: showWords };
        let stale = false;
        picture = null;
        document.fonts.ready.then(() => {
            if (stale) return;
            drawCard(canvas, card, opts);
            canvas.toBlob((blob) => {
                if (stale) return;
                if (blob) picture = new File([blob], `threadcount-${card.id}.png`, { type: "image/png" });
                else shareError = "This browser couldn't make the picture.";
            }, "image/png");
        });
        return () => (stale = true);
    });

    async function share() {
        shareError = "";
        try {
            await navigator.share({ files: [picture] });
        } catch (err) {
            if (err?.name !== "AbortError") shareError = "Couldn't open sharing. Save the picture instead.";
        }
    }

    function save() {
        const url = URL.createObjectURL(picture);
        const a = document.createElement("a");
        a.href = url;
        a.download = picture.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }

    const pickerId = `${Math.random().toString(36).slice(2, 9)}-story`;
</script>

<Card title="Your story">
    {#snippet aside()}
        <label class="picker" for={pickerId}>
            <span>You and</span>
            <select id={pickerId} value={selected} onchange={(e) => onselect(Number(e.currentTarget.value))}>
                {#each people as p (p.i)}<option value={p.i}>{p.label}</option>{/each}
            </select>
        </label>
    {/snippet}

    {#if error}
        <p class="error" role="alert">{error}</p>
    {:else if !story}
        <p class="status" role="status">
            {#if loading}<Spinner size={16} stroke={2} /> Reading your story…{:else}No messages to tell a story from.{/if}
        </p>
    {:else}
        <div class="lead">
            <p>{cards.length} cards on you and {name}, from the first message on.</p>
            <div class="actions">
                <Button onclick={() => player.open()}>▶ Play the story</Button>
                {#if rounds.length}<Button variant="ghost" onclick={() => quiz.open()}>Who said it?</Button>{/if}
            </div>
        </div>
        <!-- Scrollable, so it takes focus for the arrow keys. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <ul class="track" bind:this={track} onscroll={measure} tabindex="0" aria-label="Story cards">
            {#each cards as c (c.id)}
                <li class="panel">
                    <h3>{c.kicker}</h3>
                    <p class="big">{c.big}</p>
                    <p class="line">{c.line}</p>
                    {#if c.quote}<blockquote class:mine={c.quote.mine}>{c.quote.text}</blockquote>{/if}
                    {#if c.chips}<ul class="chips">{#each c.chips as chip (chip)}<li>{chip}</li>{/each}</ul>{/if}
                    <div class="foot">
                        <StoryFigure card={c} />
                        <button type="button" class="share" aria-label="Share “{c.kicker}”" onclick={() => openShare(c.id)}>Share</button>
                    </div>
                </li>
            {/each}
        </ul>
        <div class="nav">
            <Button variant="ghost" onclick={() => move(-1)} disabled={atStart} aria-label="Previous card">←</Button>
            <Button variant="ghost" onclick={() => move(1)} disabled={atEnd} aria-label="Next card">→</Button>
        </div>
    {/if}
</Card>

{#if cards.length}
    <StoryPlayer bind:this={player} {cards} hasQuiz={rounds.length > 0} onshare={openShare} onquiz={() => quiz.open()} />
{/if}
{#if rounds.length}
    <Quiz
        bind:this={quiz}
        {rounds}
        {name}
        onagain={askQuiz}
        onshare={(score, total) => {
            quizResult = { score, rounds: total };
            openShare("quiz");
        }}
    />
{/if}

<dialog bind:this={dialog} onclose={() => (sharing = null)} aria-label="Share this card">
    <div role="img" aria-label="Preview of the picture"><canvas bind:this={canvas} width={WIDTH} height={HEIGHT}></canvas></div>
    <div class="options">
        {#if named && sharing !== "quiz"}<label><input type="checkbox" bind:checked={showName} /> Show their name</label>{/if}
        {#if hasWords}<label><input type="checkbox" bind:checked={showWords} /> Show words from your messages</label>{/if}
        <p class="hint">The picture is made in this tab and goes only where you send it.</p>
        {#if shareError}<p class="error" role="alert">{shareError}</p>{/if}
        <div class="actions">
            {#if canShare}<Button onclick={share}>Share…</Button>{/if}
            <Button variant={canShare ? "ghost" : "primary"} onclick={save} disabled={!picture}>Save picture</Button>
            <Button variant="ghost" onclick={() => dialog.close()}>Close</Button>
        </div>
    </div>
</dialog>

<style>
    .picker { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .picker span { white-space: nowrap; }
    select {
        min-width: 0;
        max-width: 14rem;
        height: 36px;
        padding: 0 var(--space-2);
        border: 1px solid var(--border-strong);
        border-radius: var(--radius);
        background: var(--bg);
        color: var(--text-strong);
        font: inherit;
        font-size: var(--font-sm);
    }
    select:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .status { display: flex; align-items: center; gap: var(--space-2); margin: 0; min-height: 21rem; justify-content: center; font-size: var(--font-sm); color: var(--text-2); }
    .error { margin: 0; font-size: var(--font-xs); color: var(--tone-bad); }
    .hint { margin: 0; font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }

    .track {
        display: flex;
        gap: var(--space-4);
        margin: 0;
        padding: 0;
        list-style: none;
        overflow-x: auto;
        scroll-snap-type: x mandatory;
        scrollbar-width: none;
        border-radius: var(--radius-lg);
    }
    .track::-webkit-scrollbar { display: none; }
    .track:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .lead { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-3); margin-bottom: var(--space-4); }
    .lead p { margin: 0; font-size: var(--font-sm); color: var(--text-2); }
    .panel {
        --fig-on: var(--series-1);
        --fig-off: var(--border-strong);
        flex: 0 0 min(19rem, 88%);
        box-sizing: border-box;
        min-height: 21rem;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding: var(--space-5);
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        background: var(--surface-2);
        scroll-snap-align: start;
    }
    h3 { margin: 0; font-size: var(--font-sm); font-weight: var(--weight-medium); color: var(--accent); }
    .big { margin: 0; font-size: var(--font-2xl); font-weight: var(--weight-semibold); line-height: var(--leading-tight); letter-spacing: -0.02em; color: var(--text-strong); overflow-wrap: anywhere; }
    .line { margin: 0; font-size: var(--font-sm); line-height: var(--leading); color: var(--text); overflow-wrap: anywhere; }

    blockquote {
        align-self: flex-start;
        max-width: 92%;
        box-sizing: border-box;
        margin: 0;
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-lg);
        background: var(--surface);
        color: var(--text);
        font-size: var(--font-sm);
        line-height: 1.4;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 5;
        line-clamp: 5;
        overflow: hidden;
    }
    blockquote.mine { align-self: flex-end; background: var(--accent); color: var(--on-accent); }
    .chips { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
    .chips li { padding: 4px 10px; border-radius: var(--radius-pill); background: var(--accent-soft); color: var(--text-strong); font-size: var(--font-xs); overflow-wrap: anywhere; }

    .foot { margin-top: auto; display: flex; flex-direction: column; gap: var(--space-3); }
    .share { align-self: flex-start; min-height: 32px; padding: 0; border: 0; background: none; color: var(--text-2); font: inherit; font-size: var(--font-xs); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
    .share:hover { color: var(--text-strong); }
    .nav { display: flex; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-4); }

    dialog {
        box-sizing: border-box;
        width: min(24rem, calc(100vw - 32px));
        max-height: calc(100dvh - 32px);
        margin: auto;
        padding: var(--space-4);
        overflow: auto;
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        background: var(--surface);
        color: var(--text);
    }
    dialog::backdrop { background: var(--scrim); }
    canvas { display: block; width: auto; max-width: 100%; height: auto; max-height: 55dvh; margin: 0 auto; border-radius: var(--radius); }
    .options { display: flex; flex-direction: column; gap: var(--space-3); margin-top: var(--space-4); }
    .options label { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-sm); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
</style>
