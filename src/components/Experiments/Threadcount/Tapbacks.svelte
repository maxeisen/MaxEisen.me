<!--
    The tapbacks on a message, tucked under its bubble as in Messages. Click
    to spell out who left which.

    Props
      taps      a WordRow's taps (lib/chatdb.js)
      labelOf   (handle key) => what to call them
-->
<script>
    import { tally } from "./lib/tapbacks.js";

    let { taps, labelOf } = $props();
    let open = $state(false);
    const on = $derived(tally(taps, (key) => (key ? labelOf(key) : "Someone")));
</script>

<button type="button" class="taps num" aria-expanded={open} aria-label="Tapbacks: {on.map((t) => `${t.emoji} ${t.who}`).join('; ')}" onclick={() => (open = !open)}>
    {#each on as t (t.emoji)}<span>{t.emoji}{t.count > 1 ? ` ${t.count}` : ""}</span>{/each}
</button>
{#if open}<span class="who">{on.map((t) => `${t.emoji} ${t.who}`).join("  ·  ")}</span>{/if}

<style>
    .taps {
        position: relative;
        display: inline-flex;
        gap: 6px;
        height: 26px;
        box-sizing: border-box;
        align-items: center;
        margin: -7px 10px 2px;
        padding: 0 9px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-pill);
        background: var(--surface);
        color: var(--text-strong);
        font: inherit;
        font-size: var(--font-xs);
        line-height: 1;
        cursor: pointer;
    }
    .taps:hover { background: var(--surface-2); }
    .taps:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .who { margin: 3px 6px 0; font-size: var(--font-2xs); color: var(--text-3); overflow-wrap: anywhere; }
</style>
