<!--
    threadcount's story, about you and one person or about a group: a page
    of cards (a row to swipe through on a phone) that also play full screen
    (StoryPlayer), each of which
    can be shared as a picture (ShareCard). When there's enough to
    play with, there's a quiz too (Quiz).

    Props
      title, play   the heading and the play button
      info       what the card's info button explains (see Card)
      stats      snippet: the figures above the story
      pick       the picker's label; choices [{ value, label }], selected, onselect(value)
      subject    a string that changes when the story should be told again
      load       () => Promise of the story
      loadQuiz   () => Promise of quiz rounds
      toCards    (story, withNames, picture) => cards; picture when they're to be shared
      namesLabel what to call the names tick box, or null if there are none to show
      nameOf     (person) => a name, for the quiz
      quizIntro  the quiz's one-line introduction
      titleOf    (withNames) => what to call the keepsake
      openingOf  (withNames) => Promise of its first messages (lib/keepsake.js)
      onread({ id, onback })   opens the conversation: at a message, if given its
                 id, with a way back, if given one
-->
<script>
    import { getContext, untrack } from "svelte";
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import Attachments from "./Attachments.svelte";
    import StoryFigure from "./StoryFigure.svelte";
    import StoryPlayer from "./StoryPlayer.svelte";
    import Quiz from "./Quiz.svelte";
    import ShareCard from "./ShareCard.svelte";
    import Keepsake from "./Keepsake.svelte";
    import * as fmt from "./lib/format.js";
    import { quizCard } from "./lib/storyCards.js";

    let { title, info, stats, play, pick, choices, selected, onselect, subject, load, loadQuiz, toCards, namesLabel = null, nameOf, quizIntro, onread, titleOf, openingOf } = $props();
    const modal = getContext("simple-modal");

    // --- the story --------------------------------------------------------------
    let story = $state.raw(null);
    let error = $state("");
    let rounds = $state.raw([]);
    let player = $state(null);
    let showName = false; // names in pictures: kept from one to the next, until the story changes

    let asked = 0;
    $effect(() => {
        subject;
        untrack(() => {
            const mine = ++asked;
            story = null; // never one story under another's name
            rounds = [];
            showName = false;
            error = "";
            load().then(
                (s) => mine === asked && (story = s),
                (err) => mine === asked && (error = err.message),
            );
            loadQuiz().then(
                (r) => mine === asked && (rounds = r),
                () => {}, // the story says what went wrong
            );
        });
    });

    const cards = $derived(story ? toCards(story, true) : []);

    // --- moving through it --------------------------------------------------------
    let track = $state(null);
    let atStart = $state(true);
    let atEnd = $state(false);
    let trackWidth = $state(0); // 0 while its tab is hidden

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
    $effect(() => {
        if (trackWidth) measure();
    });
    // A new story starts from its first card.
    $effect(() => {
        if (!cards.length || !track) return;
        track.scrollLeft = 0;
        measure();
    });

    // --- what opens over it -----------------------------------------------------------
    function share(id) {
        const told = story;
        modal.open(
            ShareCard,
            {
                cardOf: (withNames) => toCards(told, withNames, true).find((c) => c.id === id),
                namesLabel,
                showName,
                onname: (on) => (showName = on),
            },
            { label: "Share this card", styleWindow: { width: "min(26rem, 100%)" } },
        );
    }
    function keep() {
        const told = story;
        modal.open(
            Keepsake,
            {
                titleOf,
                openingOf,
                namesLabel,
                count: `${fmt.int(told.total)} messages`,
                dates: `${fmt.date(told.first.ms)} to ${fmt.date(told.last)}`,
                cardsOf: (withNames) => toCards(told, withNames, true),
            },
            { label: "Keepsake", styleWindow: { width: "min(28rem, 100%)" } },
        );
    }
    function playQuiz(resume = null) {
        modal.open(
            Quiz,
            {
                first: rounds,
                resume,
                onsee: (id, state) => onread({ id, onback: { label: "Back to the quiz", go: () => playQuiz(state) } }),
                load: loadQuiz,
                nameOf,
                intro: quizIntro,
                onshare: (score, total) =>
                    modal.open(ShareCard, { cardOf: () => quizCard(score, total) }, { label: "Share your score", styleWindow: { width: "min(26rem, 100%)" } }),
            },
            { label: "Who said it?", styleWindow: { width: "min(30rem, 100%)" } },
        );
    }

    const pickerId = `${Math.random().toString(36).slice(2, 9)}-story`;
</script>

<Card {title} {info}>
    {#snippet aside()}
        <label class="picker" for={pickerId}>
            <span class="sr">{pick}</span>
            <select id={pickerId} value={selected} onchange={(e) => onselect(Number(e.currentTarget.value))}>
                {#each choices as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
            </select>
        </label>
    {/snippet}

    {@render stats?.()}

    {#if error}
        <p class="error" role="alert">{error}</p>
    {:else if !story}
        <p class="status" role="status">
            <Spinner size={16} stroke={2} /> Reading the messages…
        </p>
    {:else}
        <div class="lead">
            <Button onclick={() => player.open()}>▶ {play}</Button>
            {#if rounds.length}<Button variant="ghost" onclick={() => playQuiz()}>Who said it?</Button>{/if}
            <Button variant="ghost" onclick={() => onread()}>Read the conversation</Button>
            <Button variant="ghost" onclick={keep}>Make a keepsake</Button>
        </div>
    {/if}
</Card>

{#if story}
    <!-- Scrollable, so it takes focus for the arrow keys. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <ul class="track" bind:this={track} bind:clientWidth={trackWidth} onscroll={measure} tabindex="0" aria-label="Story cards">
        {#each cards as c (c.id)}
            <li class="panel">
                <h3>{c.kicker}</h3>
                <p class="big">{c.big}</p>
                <p class="line">{c.line}</p>
                {#if c.sent}<div class="sent" class:mine={c.sent.mine}><Attachments files={c.sent.files.slice(0, 1)} /></div>{/if}
                {#if c.quote}<blockquote class:mine={c.quote.mine}>{c.quote.text}</blockquote>{/if}
                {#if c.chips}<ul class="chips">{#each c.chips as chip (chip)}<li>{chip}</li>{/each}</ul>{/if}
                <div class="foot">
                    <StoryFigure card={c} />
                    <div class="links">
                        {#if c.messageId !== undefined}<button type="button" class="share" aria-label="{c.see ?? "See in conversation"}: {c.kicker}" onclick={() => onread({ id: c.messageId })}>{c.see ?? "See in conversation"}</button>{/if}
                        <button type="button" class="share" aria-label="Share “{c.kicker}”" onclick={() => share(c.id)}>Share</button>
                    </div>
                </div>
            </li>
        {/each}
    </ul>
    {#if !(atStart && atEnd)}<div class="nav">
        <Button variant="ghost" onclick={() => move(-1)} disabled={atStart} aria-label="Previous card">←</Button>
        <Button variant="ghost" onclick={() => move(1)} disabled={atEnd} aria-label="Next card">→</Button>
    </div>{/if}
{/if}

{#if cards.length}
    <StoryPlayer bind:this={player} label={title} {cards} hasQuiz={rounds.length > 0} onshare={share} onquiz={() => playQuiz()} onsee={(id) => onread({ id })} />
{/if}

<style>
    .picker { display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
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

    .track {
        display: flex;
        gap: var(--space-4);
        margin: var(--space-5) 0 0;
        padding: 0;
        list-style: none;
        overflow-x: auto;
        scroll-snap-type: x mandatory;
        scrollbar-width: none;
        border-radius: var(--radius-lg);
    }
    .track::-webkit-scrollbar { display: none; }
    .track:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .lead { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-5); }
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
        background: var(--surface);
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
        background: var(--surface-2);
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
    .sent { max-width: 92%; }
    .sent.mine { align-self: flex-end; }
    .chips { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
    .chips li { padding: 4px 10px; border-radius: var(--radius-pill); background: var(--accent-soft); color: var(--text-strong); font-size: var(--font-xs); overflow-wrap: anywhere; }

    .foot { margin-top: auto; display: flex; flex-direction: column; gap: var(--space-3); }
    .links { display: flex; flex-wrap: wrap; gap: 0 var(--space-4); }
    .share { align-self: flex-start; min-height: 32px; padding: 0; border: 0; background: none; color: var(--text-2); font: inherit; font-size: var(--font-xs); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
    .share:hover { color: var(--text-strong); }
    .nav { display: flex; justify-content: flex-end; gap: var(--space-2); margin-top: var(--space-4); }

    /* The last card, the summary, takes whatever's left of its row. */
    @media (min-width: 640px) {
        .track { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-5); overflow: visible; border-radius: 0; }
        .panel { min-height: 13rem; }
    }
    @media (min-width: 640px) and (max-width: 999px) {
        .panel:last-child:nth-child(odd) { grid-column: 1 / -1; }
    }
    @media (min-width: 1000px) {
        .track { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .panel:last-child:nth-child(3n + 1) { grid-column: 1 / -1; }
        .panel:last-child:nth-child(3n + 2) { grid-column: span 2; }
    }
</style>
