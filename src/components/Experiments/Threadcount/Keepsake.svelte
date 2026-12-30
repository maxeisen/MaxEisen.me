<!--
    The story as a small book to keep (lib/keepsake.js): leaf through it, name
    it, save it as a PDF. Shown in the site's modal window.

    Props
      titleOf     (withNames) => what to call it
      dates, count   for the cover
      cardsOf     (withNames) => its cards
      openingOf   (withNames) => Promise of the first messages, for a page of them
      namesLabel  what to call the names tick box, or null if there are none
-->
<script>
    import { untrack } from "svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import { keepsakePages, bind } from "./lib/keepsake.js";
    import { WIDTH, HEIGHT } from "./lib/shareImage.js";

    let { titleOf, dates, count, cardsOf, openingOf, namesLabel = null } = $props();

    let canvas = $state(null);
    // Ticked to begin with: this is a book for yourself, not a picture to post.
    let withNames = $state(true);
    let withWords = $state(true);
    let title = $state(untrack(() => titleOf(!!namesLabel)));
    let renamed = false;
    let opening = $state.raw(null);
    let at = $state(0);
    let making = $state(0); // the page being made, while saving
    let error = $state("");

    const named = $derived(withNames && !!namesLabel);
    $effect(() => {
        let stale = false;
        openingOf(named).then(
            (o) => stale || (opening = o),
            () => {}, // the book is fine without that page
        );
        return () => (stale = true);
    });
    const pages = $derived(keepsakePages({ title: title.trim() || titleOf(false), dates, count, cards: cardsOf(named), opening, words: withWords }));
    const page = $derived(Math.min(at, pages.length - 1));

    $effect(() => {
        const draw = pages[page];
        if (!canvas) return;
        let stale = false;
        document.fonts.ready.then(() => stale || draw(canvas));
        return () => (stale = true);
    });

    function onNames() {
        if (!renamed) title = titleOf(named);
    }

    async function save() {
        error = "";
        making = 1;
        try {
            const pdf = await bind(pages, title, (n) => (making = Math.min(n + 1, pages.length)));
            const url = URL.createObjectURL(pdf);
            const a = document.createElement("a");
            a.href = url;
            a.download = "threadcount-keepsake.pdf";
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (err) {
            error = err.message;
        }
        making = 0;
    }
</script>

<h2 class="modal-title">Keepsake</h2>
<p class="modal-meta">Your story as a small book, ready to print. It's made in this tab.</p>
<div class="preview" role="img" aria-label="Page {page + 1} of {pages.length}"><canvas bind:this={canvas} width={WIDTH} height={HEIGHT}></canvas></div>
<div class="leaf">
    <Button variant="ghost" onclick={() => (at = page - 1)} disabled={page === 0} aria-label="Previous page">←</Button>
    <span class="num">{page + 1} of {pages.length}</span>
    <Button variant="ghost" onclick={() => (at = page + 1)} disabled={page === pages.length - 1} aria-label="Next page">→</Button>
</div>
<div class="options">
    <label class="title">Title <input type="text" maxlength="80" bind:value={title} oninput={() => (renamed = true)} /></label>
    {#if namesLabel}<label><input type="checkbox" bind:checked={withNames} onchange={onNames} /> {namesLabel}</label>{/if}
    <label><input type="checkbox" bind:checked={withWords} /> Show words from your messages</label>
    {#if error}<p role="alert">{error}</p>{/if}
    <div><Button onclick={save} disabled={making > 0}>{making ? `Making page ${making} of ${pages.length}…` : "Save PDF"}</Button></div>
</div>

<style>
    .preview { margin-top: var(--space-4); }
    canvas { display: block; width: auto; max-width: 100%; height: auto; max-height: 42dvh; margin: 0 auto; border-radius: var(--radius-sm); box-shadow: var(--shadow-pop); }
    .leaf { display: flex; align-items: center; justify-content: center; gap: var(--space-3); margin-top: var(--space-3); font-size: var(--font-xs); color: var(--text-2); }
    .options { display: flex; flex-direction: column; gap: var(--space-3); margin-top: var(--space-4); }
    label { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-sm); }
    .title input { flex: 1; min-width: 0; height: 40px; padding: 0 var(--space-3); border: 1px solid var(--border-strong); border-radius: var(--radius); background: var(--bg); color: var(--text-strong); font: inherit; }
    .title input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    p[role="alert"] { margin: 0; font-size: var(--font-xs); color: var(--tone-bad); }
</style>
