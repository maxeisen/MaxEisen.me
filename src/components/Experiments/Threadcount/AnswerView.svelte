<!--
    What an "Ask" query returned, laid out for what it is (lib/answer.js):
    messages as bubbles, a ranking as bars, one value large, one row as
    facts, and anything else as a table. A table is always a click away.

    Props
      result    { columns, rows, truncated, ms }
      words     openWords(), to find messages' conversations
      onopen    ({ key or group, id }) → show that message in its conversation
      labelOf   (handle key) => a name, for tapbacks
-->
<script>
    import { describe, toTable } from "./lib/answer.js";
    import Attachments from "./Attachments.svelte";
    import Tapbacks from "./Tapbacks.svelte";
    import * as fmt from "./lib/format.js";

    let { result, words, onopen, labelOf } = $props();

    const PAGE = 20;
    let asTable = $state(false);
    let limit = $state(PAGE);
    let places = $state.raw(new Map()); // message id → { key } or { group }, and its taps and files

    const answer = $derived(describe(result));
    const hasTable = $derived(answer.kind === "messages" || answer.kind === "ranking");
    const view = $derived(asTable && hasTable ? toTable(result) : answer);
    const items = $derived(view.kind === "messages" ? view.messages : (view.rows ?? []));
    const peak = $derived(view.kind === "ranking" ? Math.max(1, ...view.rows.map((r) => r.value)) : 1);

    // A new result starts over, and its messages are looked up.
    $effect(() => {
        const a = answer;
        asTable = false;
        limit = PAGE;
        places = new Map();
        if (a.kind !== "messages") return;
        const messages = a.messages.filter((m) => m.id !== null).map(({ id, text }) => ({ id, text }));
        if (!messages.length) return;
        let stale = false;
        words.ask("locate", { messages }).then(
            (found) => !stale && (places = new Map(found)),
            () => {}, // the answer stands without the links
        );
        return () => (stale = true);
    });

    function from(m) {
        if (m.mine === true) return m.who && !m.group ? `You to ${m.who}` : "You";
        return m.who ?? (m.mine === false ? "Them" : "");
    }
</script>

{#if view.kind === "empty"}
    <p class="empty">Nothing matches.</p>
{:else if view.kind === "single"}
    <p class="single" class:long={view.long}>{view.text}</p>
{:else if view.kind === "record"}
    <dl class="record">
        {#each view.fields as f, i (i)}<div><dt>{f.label}</dt><dd>{f.text}</dd></div>{/each}
    </dl>
{:else if view.kind === "messages"}
    <ol class="messages">
        {#each items.slice(0, limit) as m, i (i)}
            <li class:mine={m.mine === true}>
                <p class="meta">
                    {#if from(m)}<strong>{from(m)}</strong>{/if}
                    {#if m.group}<span>in {m.group}</span>{/if}
                    {#if m.when}<span>{m.when}</span>{/if}
                </p>
                {#if places.get(m.id)?.files}<Attachments files={places.get(m.id).files} />{/if}
                {#if m.text !== null || !places.get(m.id)?.files}<div class="bubble" class:note={m.text === null}>{m.text ?? "No text, only an attachment"}</div>{/if}
                {#if places.get(m.id)?.taps}<Tapbacks taps={places.get(m.id).taps} {labelOf} />{/if}
                {#if m.extras.length || places.has(m.id)}
                    <p class="meta">
                        {#each m.extras as x (x.label)}<span>{x.label}: {x.text}</span>{/each}
                        {#if places.has(m.id)}<button type="button" class="link" onclick={() => onopen({ key: places.get(m.id).key, group: places.get(m.id).group, id: m.id })}>See in conversation</button>{/if}
                    </p>
                {/if}
            </li>
        {/each}
    </ol>
{:else if view.kind === "ranking"}
    <ol class="ranking" aria-label="{view.unit} by {view.label}">
        {#each items.slice(0, limit) as r, i (i)}
            <li>
                <span class="label">{r.label}</span>
                <span class="value num">{r.text}</span>
                <span class="meter" aria-hidden="true"><span style:width="{(r.value / peak) * 100}%"></span></span>
            </li>
        {/each}
    </ol>
{:else}
    <!-- Scrollable, so it takes focus for the arrow keys. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="table-wrap" tabindex="0" role="region" aria-label="Results">
        <table>
            <thead><tr>{#each view.columns as c, i (i)}<th class:numeric={c.numeric}>{c.label}</th>{/each}</tr></thead>
            <tbody>
                {#each items.slice(0, limit) as row, r (r)}
                    <tr>{#each row as v, i (i)}<td class:numeric={view.columns[i].numeric} class:wide={v.length > 40}>{v}</td>{/each}</tr>
                {/each}
            </tbody>
        </table>
    </div>
{/if}

{#if items.length > 1}
    <div class="foot">
        <span class="num">
            {items.length > limit ? `${limit} of ${fmt.int(items.length)}` : fmt.int(items.length)}
            {view.kind === "messages" ? "messages" : "rows"}{result.truncated ? " (the first 500 found)" : ""}
        </span>
        {#if items.length > limit}<button type="button" class="link" onclick={() => (limit += 50)}>Show more</button>{/if}
        {#if hasTable}<button type="button" class="link" onclick={() => (asTable = !asTable)}>{asTable ? (answer.kind === "messages" ? "View as messages" : "View as bars") : "View as table"}</button>{/if}
    </div>
{/if}

<style>
    p, dl, ol { margin: 0; padding: 0; }
    ol { list-style: none; }
    .empty { font-size: var(--font-sm); color: var(--text-2); }
    .single { font-size: clamp(2.25rem, 7vw, 3.5rem); font-weight: var(--weight-semibold); line-height: 1.05; letter-spacing: -0.03em; color: var(--text-strong); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .single.long { font-size: var(--font-lg); font-weight: var(--weight-regular); line-height: var(--leading); letter-spacing: 0; white-space: pre-wrap; }

    .record { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: var(--space-4); }
    dt { font-size: var(--font-xs); color: var(--text-2); }
    dd { margin: 2px 0 0; font-size: var(--font-lg); font-weight: var(--weight-semibold); color: var(--text-strong); overflow-wrap: anywhere; }

    .messages { display: flex; flex-direction: column; gap: var(--space-5); }
    .messages li { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-1); }
    .messages li.mine { align-items: flex-end; }
    .mine .meta { justify-content: flex-end; }
    .meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px var(--space-3); padding: 0 var(--space-1); font-size: var(--font-xs); color: var(--text-2); }
    .meta strong { font-weight: var(--weight-semibold); color: var(--text-strong); }
    .bubble {
        max-width: min(100%, 38rem);
        box-sizing: border-box;
        padding: 10px 15px;
        border-radius: 18px;
        background: var(--surface-2);
        color: var(--text-strong);
        font-size: var(--font-md);
        line-height: 1.45;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    .mine .bubble { background: var(--accent); color: var(--on-accent); }
    .bubble.note { border: 1px solid var(--border-strong); background: none; color: var(--text-2); font-size: var(--font-sm); font-style: italic; }

    .ranking { display: flex; flex-direction: column; gap: var(--space-3); }
    .ranking li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-1) var(--space-3); font-size: var(--font-sm); }
    .label { color: var(--text-strong); overflow-wrap: anywhere; }
    .value { font-weight: var(--weight-semibold); color: var(--text-strong); }
    .meter { grid-column: 1 / -1; height: 8px; border-radius: var(--radius-pill); background: var(--surface-2); overflow: hidden; }
    .meter span { display: block; height: 100%; border-radius: inherit; background: var(--series-1); }

    .table-wrap { max-height: 32rem; overflow: auto; border: 1px solid var(--border); border-radius: var(--radius); }
    .table-wrap:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: var(--font-sm); }
    th { position: sticky; top: 0; padding: var(--space-2) var(--space-3); background: var(--surface-2); text-align: left; font-size: var(--font-xs); font-weight: var(--weight-medium); color: var(--text-2); white-space: nowrap; }
    td { padding: var(--space-3); border-top: 1px solid var(--border); color: var(--text); line-height: 1.4; vertical-align: top; white-space: nowrap; }
    td.wide { min-width: 18rem; white-space: pre-wrap; overflow-wrap: anywhere; }
    .numeric { text-align: right; font-variant-numeric: tabular-nums; }

    .foot { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2) var(--space-4); margin-top: var(--space-4); font-size: var(--font-xs); color: var(--text-2); }
    .link { padding: 4px 0; border: 0; background: none; color: var(--accent); font: inherit; font-size: var(--font-xs); font-weight: var(--weight-medium); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
    .link:hover { color: var(--accent-hover); }
</style>
