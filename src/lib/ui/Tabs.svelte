<!--
    A row of tabs. The page renders the panels, each with role="tabpanel",
    id="{id}-panel-{key}" and aria-labelledby="{id}-tab-{key}".

    Props
      tabs    [{ key, label }]
      active  the key showing (bindable)
      id      prefix for the ids above
      label   what the tabs are of, for screen readers
-->
<script>
    let { tabs, active = $bindable(), id, label } = $props();
    let list = $state(null);

    function onKey(e) {
        const at = tabs.findIndex((t) => t.key === active);
        const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        const next = (to + tabs.length) % tabs.length;
        active = tabs[next].key;
        list.children[next].focus();
    }
</script>

<div class="tabs" role="tablist" aria-label={label} tabindex="-1" bind:this={list} onkeydown={onKey}>
    {#each tabs as t (t.key)}
        <button
            type="button"
            role="tab"
            id="{id}-tab-{t.key}"
            aria-controls="{id}-panel-{t.key}"
            aria-selected={t.key === active}
            tabindex={t.key === active ? 0 : -1}
            onclick={() => (active = t.key)}
        >{t.label}</button>
    {/each}
</div>

<style>
    .tabs { display: flex; gap: var(--space-1); overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid var(--border); }
    .tabs::-webkit-scrollbar { display: none; }
    button {
        min-height: 44px;
        padding: 0 var(--space-3);
        border: 0;
        border-bottom: 2px solid transparent;
        background: none;
        color: var(--text-2);
        font: inherit;
        font-size: var(--font-sm);
        font-weight: var(--weight-medium);
        white-space: nowrap;
        cursor: pointer;
        transition: color var(--dur-fast) var(--ease), border-color var(--dur-fast) var(--ease);
    }
    button:hover { color: var(--text-strong); }
    button[aria-selected="true"] { border-color: var(--accent); color: var(--text-strong); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
</style>
