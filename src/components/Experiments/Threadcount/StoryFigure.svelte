<!--
    A story card's figure: small bars, you against them, or a short list.
    Shared by the cards (StoryCard) and the player (StoryPlayer), which set
    --fig-on and --fig-off.
-->
<script>
    let { card } = $props();
    const peak = $derived(Math.max(1, ...(card.bars?.values ?? card.versus?.map((v) => v.value) ?? [])));
</script>

{#if card.bars}
    <svg class="bars" viewBox="0 0 {card.bars.values.length} 100" preserveAspectRatio="none" aria-hidden="true">
        {#each card.bars.values as v, i (i)}
            <rect x={i + 0.14} width="0.72" y={100 - (v / peak) * 100} height={(v / peak) * 100} class:on={card.bars.highlight < 0 || card.bars.highlight === i} />
        {/each}
    </svg>
{:else if card.versus || card.list}
    <dl>
        {#each card.versus ?? card.list as r, i (r.label)}
            <div class="row">
                <dt>{r.label}</dt>
                <dd>{r.text ?? r.value}</dd>
                {#if card.versus}<span class="meter" aria-hidden="true"><span class:on={i === 0} style:width="{(r.value / peak) * 100}%"></span></span>{/if}
            </div>
        {/each}
    </dl>
{/if}

<style>
    .bars { display: block; width: 100%; height: var(--fig-height, 72px); }
    .bars rect { fill: var(--fig-off); }
    .bars rect.on { fill: var(--fig-on); }
    dl { margin: 0; display: flex; flex-direction: column; gap: var(--space-2); font-size: var(--fig-font, var(--font-xs)); }
    .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--space-1) var(--space-3); }
    dt { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    dd { margin: 0; font-weight: var(--weight-semibold); font-variant-numeric: tabular-nums; }
    .meter { flex-basis: 100%; height: 8px; border-radius: var(--radius-pill); overflow: hidden; }
    .meter span { display: block; height: 100%; border-radius: inherit; background: var(--fig-off); }
    .meter span.on { background: var(--fig-on); }
</style>
