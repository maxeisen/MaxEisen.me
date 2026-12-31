<!--
    A story card or quiz score as a picture (lib/shareImage.js), in the
    site's modal window. It leaves out names and anything quoted from a
    message until each is ticked, and is previewed before it goes anywhere.
    A card that's nothing but words (your dialect) always has them.

    Props
      cardOf      (withNames) => the card to draw
      namesLabel  what to call the names tick box, or null for none
      showName    whether it starts ticked; onname(ticked) when that changes
-->
<script>
    import { untrack } from "svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import { drawCard, WIDTH, HEIGHT } from "./lib/shareImage.js";

    let { cardOf, namesLabel = null, showName = false, onname } = $props();

    let canvas = $state(null);
    let withName = $state(untrack(() => showName));
    let withWords = $state(false);
    let picture = $state.raw(null); // File
    let error = $state("");

    const card = $derived(cardOf(withName && !!namesLabel));
    // Only offered on a card with a name in it.
    const hasName = $derived(!!namesLabel && JSON.stringify(cardOf(true)) !== JSON.stringify(cardOf(false)));
    const isWords = $derived(!!card?.chips);
    const canShare = $derived(!!picture && !!navigator.canShare?.({ files: [picture] }));

    // Drawn ahead of the click: browsers only let a share follow one directly.
    $effect(() => {
        if (!card || !canvas) return;
        const drawn = card;
        const opts = { words: withWords || isWords };
        let stale = false;
        picture = null;
        document.fonts.ready.then(() => {
            if (stale) return;
            drawCard(canvas, drawn, opts);
            canvas.toBlob((blob) => {
                if (stale) return;
                if (blob) picture = new File([blob], `threadcount-${drawn.id}.png`, { type: "image/png" });
                else error = "This browser couldn't make the picture.";
            }, "image/png");
        });
        return () => (stale = true);
    });

    async function share() {
        error = "";
        try {
            await navigator.share({ files: [picture] });
        } catch (err) {
            if (err?.name !== "AbortError") error = "Couldn't open sharing. Save the picture instead.";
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
</script>

<h2 class="modal-title">Share</h2>
<div class="preview" role="img" aria-label="Preview of the picture"><canvas bind:this={canvas} width={WIDTH} height={HEIGHT}></canvas></div>
<div class="options">
    {#if hasName}<label><input type="checkbox" bind:checked={withName} onchange={() => onname?.(withName)} /> {namesLabel}</label>{/if}
    {#if card?.quote && !isWords}<label><input type="checkbox" bind:checked={withWords} /> Show words from your messages</label>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="actions">
        {#if canShare}<Button onclick={share}>Share…</Button>{/if}
        <Button variant={canShare ? "ghost" : "primary"} onclick={save} disabled={!picture}>Save picture</Button>
    </div>
</div>

<style>
    .preview { margin-top: var(--space-4); }
    canvas { display: block; width: auto; max-width: 100%; height: auto; max-height: 50dvh; margin: 0 auto; border-radius: var(--radius); }
    .options { display: flex; flex-direction: column; gap: var(--space-3); margin-top: var(--space-4); }
    label { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-sm); }
    p { margin: 0; font-size: var(--font-xs); color: var(--tone-bad); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
</style>
