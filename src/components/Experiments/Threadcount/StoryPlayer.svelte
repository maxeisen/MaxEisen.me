<!--
    The story, full screen, one card at a time: click or tap to go on (the
    left third goes back), or use the arrow keys or the buttons. It moves
    only when asked, so everyone reads at their own pace.

    Props
      label     what the story is called
      cards     storyCards() or groupCards()
      hasQuiz   whether the last card leads on to the quiz
      onshare(id), onquiz(), onsee(message id)
    Call open() to start it. It sits under the site's modal window, so a card
    can be shared from here.
-->
<script>
    import { tick } from "svelte";
    import Attachments from "./Attachments.svelte";
    import StoryFigure from "./StoryFigure.svelte";
    import { toneOf } from "./lib/storyCards.js";

    let { label, cards, hasQuiz = false, onshare, onquiz, onsee } = $props();

    let overlay = $state(null);
    let showing = $state(false);
    let before = null; // what to put back on closing: { overflow, focus }
    let at = $state(0);
    const card = $derived(cards[Math.min(at, cards.length - 1)]);
    const tone = $derived(toneOf(card?.id));
    const isLast = $derived(at >= cards.length - 1);

    export async function open() {
        at = 0;
        showing = true;
        const page = document.documentElement;
        before = { overflow: page.style.overflow, focus: document.activeElement };
        page.style.overflow = "hidden";
        await tick();
        overlay?.focus();
    }
    // The page is put back here and not in an effect: the quiz may open its
    // modal next, which notes how the page was.
    function close() {
        if (!before) return;
        showing = false;
        document.documentElement.style.overflow = before.overflow;
        before.focus?.focus?.({ preventScroll: true });
        before = null;
    }
    $effect(() => close);

    function back() {
        if (at > 0) at--;
    }
    function next() {
        if (!isLast) at++;
    }
    function finish() {
        close();
        if (hasQuiz) onquiz();
    }
    function onStage(e) {
        if (e.target.closest("button")) return;
        const box = e.currentTarget.getBoundingClientRect();
        if (e.clientX - box.left < box.width / 3) back();
        else next();
    }
    function onKey(e) {
        if (e.key === "ArrowRight") next();
        else if (e.key === "ArrowLeft") back();
        else if (e.key === "Escape") close();
        else if (e.key === "Tab") return keepFocusIn(e);
        else return;
        e.preventDefault();
    }
    function keepFocusIn(e) {
        const all = [...overlay.querySelectorAll("button:not(:disabled)")];
        const at = document.activeElement;
        if (e.shiftKey ? at !== all[0] && at !== overlay : at !== all[all.length - 1]) return;
        e.preventDefault();
        all[e.shiftKey ? all.length - 1 : 0].focus();
    }
</script>

{#if showing && card}
<div class="player" role="dialog" aria-modal="true" tabindex="-1" bind:this={overlay} onkeydown={onKey} aria-label={label} style:--tone={tone.bg} style:--tone-accent={tone.accent}>
        <div class="top">
            <div class="progress" role="img" aria-label="Card {at + 1} of {cards.length}">
                {#each cards as c, i (c.id)}<span class:done={i <= at}></span>{/each}
            </div>
            <button type="button" onclick={() => close()} aria-label="Close story">✕</button>
        </div>
        <!-- The buttons below and the arrow keys do the same. -->
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="stage" onclick={onStage} aria-live="polite">
            {#key card.id}
                <div class="card">
                    <p class="kicker">{card.kicker}</p>
                    <p class="big">{card.big}</p>
                    <p class="line">{card.line}</p>
                    {#if card.sent}<div class="sent" class:mine={card.sent.mine}><Attachments files={card.sent.files.slice(0, 1)} /></div>{/if}
                    {#if card.quote}<blockquote class:mine={card.quote.mine}>{card.quote.text}</blockquote>{/if}
                    {#if card.chips}<ul>{#each card.chips as chip (chip)}<li>{chip}</li>{/each}</ul>{/if}
                    <div class="figure"><StoryFigure {card} /></div>
                    {#if card.messageId !== undefined}<button type="button" class="see" onclick={() => onsee(card.messageId)}>{card.see ?? "See in conversation"}</button>{/if}
                </div>
            {/key}
        </div>
        <div class="controls">
            <button type="button" onclick={back} disabled={at === 0}>Back</button>
            <button type="button" onclick={() => onshare(card.id)}>Share</button>
            {#if isLast}
                <button type="button" class="go" onclick={finish}>{hasQuiz ? "Play “Who said it?”" : "Done"}</button>
            {:else}
                <button type="button" class="go" onclick={next}>Next</button>
            {/if}
        </div>
</div>
{/if}

<style>
    .player {
        --paper: #f4efe6;
        --fig-on: var(--tone-accent);
        --fig-off: rgba(244, 239, 230, 0.28);
        --fig-height: min(26dvh, 220px);
        --fig-font: var(--font-lg);
        box-sizing: border-box;
        position: fixed;
        inset: 0;
        z-index: var(--z-overlay);
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: max(var(--space-4), env(safe-area-inset-top)) var(--space-5) max(var(--space-4), env(safe-area-inset-bottom));
        outline: none;
        background: var(--tone);
        color: var(--paper);
        transition: background 400ms var(--ease);
    }
    .top, .stage, .controls { width: 100%; max-width: 40rem; }
    .top { display: flex; align-items: center; gap: var(--space-3); }
    .progress { flex: 1; display: flex; gap: 4px; }
    .progress span { flex: 1; height: 4px; border-radius: var(--radius-pill); background: rgba(244, 239, 230, 0.25); }
    .progress span.done { background: var(--paper); }

    .stage { flex: 1; min-height: 0; overflow-y: auto; display: flex; cursor: pointer; }
    .card { width: 100%; margin: auto 0; padding: var(--space-5) 0; display: flex; flex-direction: column; gap: var(--space-4); }
    .card > * { animation: rise 520ms var(--ease) both; }
    .card > :nth-child(2) { animation-delay: 140ms; }
    .card > :nth-child(3) { animation-delay: 320ms; }
    .card > :nth-child(n + 4) { animation-delay: 480ms; }
    @keyframes rise { from { opacity: 0; transform: translateY(18px); } }

    p { margin: 0; color: inherit; overflow-wrap: anywhere; } /* the site colours every p */
    .kicker { font-size: var(--font-lg); font-weight: var(--weight-medium); color: var(--tone-accent); }
    .big { font-size: clamp(2.75rem, 11vw, 5.25rem); font-weight: var(--weight-semibold); line-height: 1.02; letter-spacing: -0.035em; text-wrap: balance; }
    .line { max-width: 32rem; font-size: clamp(1.125rem, 3.4vw, 1.375rem); line-height: 1.45; }
    blockquote { align-self: flex-start; max-width: 90%; box-sizing: border-box; margin: 0; padding: var(--space-3) var(--space-4); border-radius: 20px; background: rgba(244, 239, 230, 0.14); font-size: var(--font-lg); line-height: 1.4; overflow-wrap: anywhere; }
    .sent { max-width: 90%; }
    .sent.mine { align-self: flex-end; }
    blockquote.mine { align-self: flex-end; background: var(--tone-accent); color: var(--tone); }
    ul { display: flex; flex-wrap: wrap; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
    li { padding: var(--space-2) var(--space-4); border-radius: var(--radius-pill); background: rgba(244, 239, 230, 0.14); font-size: var(--font-lg); overflow-wrap: anywhere; }
    .figure:empty { display: none; }

    .controls { display: flex; gap: var(--space-2); }
    button { min-height: 44px; padding: 0 var(--space-4); border: 1px solid rgba(244, 239, 230, 0.4); border-radius: var(--radius); background: none; color: var(--paper); font: inherit; font-size: var(--font-sm); font-weight: var(--weight-medium); cursor: pointer; }
    button:hover:not(:disabled) { background: rgba(244, 239, 230, 0.12); }
    button:disabled { opacity: 0.4; cursor: default; }
    button:focus-visible { outline: 2px solid var(--tone-accent); outline-offset: 2px; }
    .see { align-self: flex-start; }
    .go { margin-left: auto; background: var(--paper); color: #15130f; border-color: transparent; }
    .go:hover:not(:disabled) { background: #fff; }

    @media (prefers-reduced-motion: reduce) {
        .card > * { animation: none; }
        .player { transition: none; }
    }
</style>
