<!--
    /experiments — the catalog of code experiments. The list comes from
    experiments.js; each row links to the experiment's own page.

    Like /blog, not in the site nav and marked noindex for now.
-->
<script>
    import SiteNav from "../../lib/ui/SiteNav.svelte";
    import PageHeader from "../../lib/ui/PageHeader.svelte";
    import Tag from "../../lib/ui/Tag.svelte";
    import { EXPERIMENTS } from "./experiments.js";

    const STATUS = {
        live: { label: "Live", tone: "good" },
        rough: { label: "Rough", tone: "warn" },
    };

    const month = (iso) =>
        new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
</script>

<svelte:head>
    <title>Experiments — Max Eisen</title>
    <meta name="description" content="Small code experiments by Max Eisen: things that are fun to build and try." />
    <meta name="robots" content="noindex" />
</svelte:head>

<SiteNav />

<main class="experiments-page">
    <PageHeader
        kicker="Lab"
        title="Experiments"
        subtitle="Small things I built to see whether they'd work. Some do."
    />

    <ol class="list">
        {#each EXPERIMENTS as exp (exp.slug)}
            {@const status = STATUS[exp.status] ?? STATUS.rough}
            <li>
                <a class="row" href={exp.href}>
                    <time class="date num" datetime={exp.date}>{month(exp.date)}</time>
                    <span class="text">
                        <span class="title-line">
                            <span class="title">{exp.title}</span>
                            <Tag tone={status.tone} dot>{status.label}</Tag>
                        </span>
                        <span class="summary">{exp.summary}</span>
                        {#if exp.tags?.length}
                            <span class="tags">{#each exp.tags as t}<span>{t}</span>{/each}</span>
                        {/if}
                    </span>
                    <svg class="arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
                </a>
            </li>
        {/each}
    </ol>
</main>

<style>
    .experiments-page {
        max-width: 860px;
        margin: 0 auto;
        padding: var(--space-7) var(--page-gutter) var(--space-8);
    }

    .list {
        margin: 0;
        padding: 0;
        list-style: none;
        border-top: 1px solid var(--border);
    }
    .list li { border-bottom: 1px solid var(--border); }

    .row {
        display: grid;
        grid-template-columns: 7.5rem minmax(0, 1fr) auto;
        align-items: baseline;
        gap: var(--space-4);
        padding: var(--space-5) var(--space-3);
        margin: 0 calc(-1 * var(--space-3));
        border-radius: var(--radius);
        color: var(--text);
        transition: background var(--dur-fast) var(--ease);
    }
    .row:hover { background: var(--surface-2); color: var(--text); }
    .row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

    .date { font-size: var(--font-xs); color: var(--text-3); white-space: nowrap; }
    .text { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
    .title-line { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
    .title {
        font-family: var(--font-mono);
        font-size: var(--font-lg);
        font-weight: var(--weight-semibold);
        letter-spacing: -0.01em;
        line-height: var(--leading-tight);
        color: var(--text-strong);
    }
    .summary { font-size: var(--font-sm); line-height: var(--leading); color: var(--text-2); }
    .tags {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1) var(--space-3);
        margin-top: var(--space-1);
        font-size: var(--font-2xs);
        color: var(--text-3);
    }
    .arrow {
        align-self: center;
        width: 16px;
        height: 16px;
        fill: none;
        stroke: var(--text-3);
        stroke-width: 1.6;
        stroke-linecap: round;
        stroke-linejoin: round;
        opacity: 0;
        transform: translateX(-4px);
        transition: opacity var(--dur-fast) var(--ease), transform var(--dur) var(--ease);
    }
    .row:hover .arrow,
    .row:focus-visible .arrow { opacity: 1; transform: none; stroke: var(--text-strong); }

    @media (max-width: 620px) {
        .row { grid-template-columns: minmax(0, 1fr); gap: var(--space-2); padding: var(--space-4) var(--space-3); }
        .arrow { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
        .arrow { transform: none; transition: none; }
    }
</style>
