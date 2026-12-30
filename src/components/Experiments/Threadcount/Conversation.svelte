<!--
    One whole conversation, with a person or a group, full screen: scroll it,
    search it, jump to a month.

    A thread can be hundreds of thousands of messages, so only a window of
    them is on the page. Scrolling near an end adds more there and drops
    some from the other, holding whatever you're reading still.

    Props
      words    openWords()
    Call open({ keys, name, id? }) for a person, or open({ group, name, people,
    labelOf, id? }) for a group: its id, how many are in it, and what to call
    whoever a handle key belongs to. With a message's id it opens there,
    otherwise at the latest.
-->
<script>
    import { tick } from "svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import { stretch, monthStarts, search, highlight } from "./lib/conversation.js";
    import { tally } from "./lib/tapbacks.js";
    import * as fmt from "./lib/format.js";

    let { words } = $props();

    const STEP = 80; // messages added at a time
    const MOST = 320; // on the page at once
    const EDGE = 900; // px from an end at which more are added

    let dialog = $state(null);
    let scroller = $state(null);
    let name = $state("");
    let people = $state(0); // in a group; 0 one-on-one
    let labelOf = $state.raw(() => "");
    let detail = $state(-1); // the message whose tapbacks are spelled out
    let talk = $state.raw(null);
    let error = $state("");
    let from = $state(0);
    let to = $state(0);
    let month = $state(""); // the month at the top of the screen
    let marked = $state(-1); // the message jumped to
    let opening = 0;
    let moving = false; // the window is being changed: ignore scroll events

    const total = $derived(talk ? talk.ms.length : 0);
    const shown = $derived(talk ? stretch(talk, from, to) : []);
    const months = $derived(talk ? monthStarts(talk.ms) : []);
    const years = $derived([...new Set(months.map((m) => m.year))]);

    export async function open({ keys = [], group, name: who, people: count = 0, labelOf: label = () => who, id = null }) {
        const mine = ++opening;
        name = who;
        people = count;
        labelOf = label;
        detail = -1;
        talk = null;
        error = "";
        query = "";
        marked = -1;
        from = to = 0;
        if (!dialog.open) dialog.showModal();
        try {
            const result = await words.ask("conversation", group === undefined ? { keys: [...keys] } : { group });
            if (mine !== opening) return;
            talk = result;
            await tick();
            const at = id === null ? -1 : result.ids.indexOf(id);
            if (at >= 0) jumpTo(at, { mark: true });
            else jumpTo(result.ms.length - 1, { block: "end" });
        } catch (err) {
            if (mine === opening) error = err.message;
        }
    }

    function onClose() {
        opening++;
        talk = null; // it can be large
    }

    const rowOf = (i) => scroller?.querySelector(`[data-i="${i}"]`);

    /** Show message i, wherever it is. block: where on the screen. */
    async function jumpTo(i, { mark = false, block = "center" } = {}) {
        if (i < 0 || !total) return;
        moving = true;
        from = Math.max(0, Math.min(i - STEP, total - STEP * 2));
        to = Math.min(total, from + STEP * 2);
        marked = mark ? i : -1;
        await tick();
        // Not scrollIntoView(): it scrolls the dialog too, header and all.
        const row = rowOf(i)?.getBoundingClientRect();
        if (row) {
            const box = scroller.getBoundingClientRect();
            const spare = box.height - row.height;
            const gap = block === "start" ? 0 : block === "end" ? spare - 24 : Math.max(0, spare / 2);
            scroller.scrollTop += row.top - box.top - gap;
        }
        readMonth();
        requestAnimationFrame(() => (moving = false));
    }

    /** The first message at least partly on screen. */
    function topRow() {
        const top = scroller.getBoundingClientRect().top;
        const rows = scroller.querySelectorAll("[data-i]");
        let lo = 0;
        let hi = rows.length - 1;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (rows[mid].getBoundingClientRect().bottom > top) hi = mid;
            else lo = mid + 1;
        }
        return rows[lo] ?? null;
    }

    function readMonth() {
        const row = scroller && topRow();
        if (!row) return;
        const d = new Date(talk.ms[Number(row.dataset.i)]);
        month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    }

    async function onScroll() {
        if (moving || !talk) return;
        readMonth();
        const above = scroller.scrollTop;
        const below = scroller.scrollHeight - scroller.clientHeight - above;
        let nextFrom = from;
        let nextTo = to;
        if (above < EDGE && from > 0) {
            nextFrom = Math.max(0, from - STEP);
            nextTo = Math.min(to, nextFrom + MOST);
        } else if (below < EDGE && to < total) {
            nextTo = Math.min(total, to + STEP);
            nextFrom = Math.max(from, nextTo - MOST);
        } else return;

        moving = true;
        const anchor = topRow();
        const i = anchor.dataset.i;
        const was = anchor.getBoundingClientRect().top;
        from = nextFrom;
        to = nextTo;
        await tick();
        const now = rowOf(i)?.getBoundingClientRect().top;
        if (now !== undefined) scroller.scrollTop += now - was;
        moving = false;
    }

    // --- search -------------------------------------------------------------------
    let query = $state("");
    let hit = $state(0); // which match, counted from the newest
    const hits = $derived(talk && query.trim() ? search(talk.texts, query).reverse() : []);

    function showHit(n) {
        if (!hits.length) return;
        hit = (n + hits.length) % hits.length;
        jumpTo(hits[hit], { mark: true });
    }
    function onQuery(e) {
        query = e.currentTarget.value;
        marked = -1;
        showHit(0);
    }
    function onSearchKey(e) {
        if (e.key !== "Enter") return;
        e.preventDefault();
        showHit(hit + (e.shiftKey ? -1 : 1));
    }

    const time = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const day = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    const monthName = (m) => new Date(m.year, m.month, 1).toLocaleDateString("en-US", { month: "long" });
</script>

<dialog bind:this={dialog} onclose={onClose} aria-label="Conversation with {name}">
    <header>
        <div class="who">
            <h2>{name}</h2>
            {#if talk}<p>{fmt.int(total)} {people ? "" : "one-on-one "}message{total === 1 ? "" : "s"}{people ? `, ${people} people` : ""}</p>{/if}
        </div>
        <button type="button" class="close" onclick={() => dialog.close()} aria-label="Close conversation">✕</button>
        <div class="tools">
            <div class="search">
                <input type="search" placeholder="Search this conversation" aria-label="Search this conversation" value={query} oninput={onQuery} onkeydown={onSearchKey} disabled={!talk} />
                {#if query.trim()}
                    <span class="count num" role="status">{hits.length ? `${fmt.int(hit + 1)} of ${fmt.int(hits.length)}` : "None"}</span>
                    <button type="button" onclick={() => showHit(hit + 1)} disabled={!hits.length} aria-label="Older match">↑</button>
                    <button type="button" onclick={() => showHit(hit - 1)} disabled={!hits.length} aria-label="Newer match">↓</button>
                {/if}
            </div>
            <div class="jump">
                <button type="button" onclick={() => jumpTo(0, { block: "start" })} disabled={!talk}>First</button>
                <select aria-label="Jump to a month" value={month} disabled={!talk} onchange={(e) => jumpTo(months.find((m) => m.key === e.currentTarget.value).index, { block: "start" })}>
                    {#each years as y (y)}
                        <optgroup label={String(y)}>
                            {#each months.filter((m) => m.year === y) as m (m.key)}<option value={m.key}>{monthName(m)} {y}</option>{/each}
                        </optgroup>
                    {/each}
                </select>
                <button type="button" onclick={() => jumpTo(total - 1, { block: "end" })} disabled={!talk}>Latest</button>
            </div>
        </div>
    </header>

    {#if error}
        <p class="state" role="alert">{error}</p>
    {:else if !talk}
        <p class="state" role="status"><Spinner size={20} stroke={2} /> Opening the conversation…</p>
    {:else}
        <!-- Scrollable, so it takes focus for the arrow and page keys. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="scroller" bind:this={scroller} onscroll={onScroll} tabindex="0" role="region" aria-label="Messages">
            <ol>
                {#each shown as m (m.i)}
                    <li data-i={m.i} class:mine={m.mine} class:ends={m.endsCluster}>
                        {#if m.newDay}<h3>{day(m.ms)}</h3>{/if}
                        {#if people && !m.mine && (m.startsCluster || m.newDay)}<span class="sender">{m.from ? labelOf(m.from) : "Someone"}</span>{/if}
                        <div class="bubble" class:marked={m.i === marked} class:note={m.text === null} title={time(m.ms)}>
                            <span class="sr">{m.mine ? "You" : people ? (m.from ? labelOf(m.from) : "Someone") : name}: </span>{#if m.text === null}{m.media ? "Photo, video or file" : "Message with no text"}{:else}{#each highlight(m.text, query) as part, p (p)}{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}{/if}
                        </div>
                        {#if m.taps}
                            {@const on = tally(m.taps, (k) => (k ? labelOf(k) : "Someone"))}
                            <button
                                type="button"
                                class="taps num"
                                aria-expanded={detail === m.i}
                                aria-label="Tapbacks: {on.map((t) => `${t.emoji} ${t.who}`).join('; ')}"
                                onclick={() => (detail = detail === m.i ? -1 : m.i)}
                            >{#each on as t (t.emoji)}<span>{t.emoji}{t.count > 1 ? ` ${t.count}` : ""}</span>{/each}</button>
                            {#if detail === m.i}<span class="time">{on.map((t) => `${t.emoji} ${t.who}`).join("  ·  ")}</span>{/if}
                        {/if}
                        {#if m.media && m.text !== null}<span class="time">with an attachment</span>{/if}
                        {#if m.endsCluster}<span class="time num">{time(m.ms)}</span>{/if}
                    </li>
                {/each}
            </ol>
        </div>
    {/if}
</dialog>

<style>
    dialog {
        box-sizing: border-box;
        width: min(46rem, 100vw);
        height: min(60rem, 100dvh);
        max-width: none;
        max-height: none;
        margin: auto;
        padding: 0;
        overflow: hidden;
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        background: var(--bg);
        color: var(--text);
    }
    dialog[open] { display: flex; flex-direction: column; }
    dialog::backdrop { background: var(--scrim); }

    header {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: var(--space-3);
        padding: max(var(--space-4), env(safe-area-inset-top)) var(--space-4) var(--space-3);
        border-bottom: 1px solid var(--border);
        background: var(--surface);
    }
    h2 { margin: 0; font-size: var(--font-lg); font-weight: var(--weight-semibold); letter-spacing: -0.01em; color: var(--text-strong); overflow-wrap: anywhere; }
    .who p { margin: 2px 0 0; font-size: var(--font-xs); color: var(--text-2); }
    .tools { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .search { flex: 1 1 15rem; display: flex; align-items: center; gap: var(--space-2); min-width: 0; }
    .jump { display: flex; gap: var(--space-2); min-width: 0; }
    .count { font-size: var(--font-xs); color: var(--text-2); white-space: nowrap; }
    input, select, button {
        height: 38px;
        box-sizing: border-box;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius);
        background: var(--bg);
        color: var(--text-strong);
        font: inherit;
        font-size: var(--font-sm);
    }
    input { flex: 1; min-width: 0; padding: 0 var(--space-3); }
    select { min-width: 0; padding: 0 var(--space-2); }
    button { min-width: 38px; padding: 0 var(--space-3); cursor: pointer; }
    button:hover:not(:disabled) { background: var(--surface-2); }
    button:disabled { opacity: 0.5; cursor: default; }
    input:focus, select:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .close { padding: 0; }

    .state { flex: 1; display: flex; align-items: center; justify-content: center; gap: var(--space-2); margin: 0; padding: var(--space-5); font-size: var(--font-sm); color: var(--text-2); }

    /* onScroll holds the place itself; the browser doing it too would double it. */
    .scroller { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; overscroll-behavior: contain; background: var(--surface); }
    .scroller:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    ol { margin: 0; padding: var(--space-3) var(--space-4) max(var(--space-5), env(safe-area-inset-bottom)); list-style: none; }
    li { display: flex; flex-direction: column; align-items: flex-start; padding-bottom: 3px; }
    li.mine { align-items: flex-end; }
    li.ends { padding-bottom: var(--space-3); }
    h3 { align-self: center; margin: var(--space-4) 0 var(--space-3); font-size: var(--font-2xs); font-weight: var(--weight-medium); color: var(--text-2); }
    .bubble {
        max-width: min(80%, 32rem);
        box-sizing: border-box;
        padding: 8px 13px;
        border-radius: 18px;
        background: var(--surface-2);
        color: var(--text-strong);
        font-size: var(--font-md);
        line-height: 1.38;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    .mine .bubble { background: var(--accent); color: var(--on-accent); }
    .bubble.note { font-size: var(--font-sm); font-style: italic; background: none; border: 1px solid var(--border-strong); color: var(--text-2); }
    .bubble.marked { outline: 3px solid var(--tone-warn); outline-offset: 2px; }
    mark { border-radius: 3px; background: #ffd84d; color: #15130f; }
    .sender { margin: var(--space-1) 13px 3px; font-size: var(--font-xs); font-weight: var(--weight-medium); color: var(--text-2); }
    /* Tucked under the bubble's edge, as in Messages. */
    .taps {
        position: relative;
        display: inline-flex;
        gap: 6px;
        min-width: 0;
        height: 26px;
        align-items: center;
        margin: -7px 10px 2px;
        padding: 0 9px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-pill);
        background: var(--surface);
        font-size: var(--font-xs);
        line-height: 1;
    }
    .taps:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .time { margin: 3px 6px 0; font-size: var(--font-2xs); color: var(--text-3); }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

    @media (max-width: 46rem) {
        dialog { height: 100dvh; border: 0; border-radius: 0; }
        input, select { font-size: 16px; } /* smaller, and iOS zooms in on focus */
        .search, .jump { flex: 1 1 100%; }
        .jump select { flex: 1; }
    }
</style>
