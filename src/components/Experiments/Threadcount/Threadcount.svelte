<!--
    /experiments/threadcount — iMessage stats from the Messages database on a
    Mac (chat.db), read in the browser. Nothing is uploaded: a worker reads
    the file into memory (lib/reader.worker.js), and everything shown is
    worked out here from the arrays it hands back (lib/stats.js).

    iOS lets no app or Shortcut read Messages' history (Shortcuts' Find
    Message returns a capped search, ~500 results), so a Mac's copy of the
    database, synced from iCloud, is the way in.
-->
<script>
    import SiteNav from "../../../lib/ui/SiteNav.svelte";
    import PageHeader from "../../../lib/ui/PageHeader.svelte";
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Stat from "../../../lib/ui/Stat.svelte";
    import StatGrid from "../../../lib/ui/StatGrid.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import ChartFrame from "../../Activity/charts/ChartFrame.svelte";
    import ChartLegend from "../../Activity/charts/ChartLegend.svelte";
    import Bars from "../../Activity/charts/Bars.svelte";
    import { axisTicks, bars, niceScale, xPct, yPct } from "../../Activity/lib/chart.js";
    import { overview, perPerson, overallReply, longestStreak, milestones } from "./lib/stats.js";
    import { parseVcards, groupPeople } from "./lib/vcard.js";
    import { displayHandle } from "./lib/handles.js";
    import { sortFiles } from "./lib/files.js";
    import { handleKey } from "./lib/handles.js";
    import AskCard from "./AskCard.svelte";
    import StoryCard from "./StoryCard.svelte";
    import { storyCards } from "./lib/storyCards.js";
    import { groupCards } from "./lib/groupCards.js";
    import { ME } from "./lib/group.js";
    import Conversation from "./Conversation.svelte";
    import { openWords } from "./lib/words.js";
    import { makeDemo } from "./lib/demo.js";
    import * as fmt from "./lib/format.js";

    // --- reading --------------------------------------------------------------
    let data = $state.raw(null);
    let cards = $state.raw([]);
    let busy = $state(false);
    let stage = $state("");
    let error = $state("");
    let notice = $state("");
    let dragging = $state(false);
    let fileInput = $state(null);

    let dbFile = $state.raw(null);
    let walFile = $state.raw(null);
    let worker = null;
    let demo = $state(false); // showing made-up messages (lib/demo.js)
    const now = Date.now();

    function read(db, wal) {
        worker?.terminate();
        worker = new Worker(new URL("./lib/reader.worker.js", import.meta.url), { type: "module" });
        busy = true;
        error = "";
        stage = "Opening the file";
        worker.onmessage = ({ data: msg }) => {
            if (msg.type === "stage") stage = msg.stage;
            else {
                if (msg.type === "done") data = msg.result;
                else error = msg.message;
                busy = false;
                worker.terminate();
                worker = null;
            }
        };
        worker.onerror = () => {
            error = "This browser couldn't read the file. Try a recent Chrome, Safari or Firefox.";
            busy = false;
            worker?.terminate();
            worker = null;
        };
        worker.postMessage({ db, wal });
    }

    async function addFiles(list) {
        const { db, wal, vcards } = sortFiles([...list]);
        if (demo) startOver(); // real files never mix with made-up ones
        error = "";
        notice = "";
        if (vcards.length) {
            const texts = await Promise.all(vcards.map((f) => f.text()));
            cards = texts.flatMap(parseVcards);
            notice = cards.length
                ? `Read ${fmt.int(cards.length)} contact${cards.length === 1 ? "" : "s"}.`
                : "That vCard file had no contacts with a phone number or email in it.";
        }
        if (db) {
            dbFile = db;
            walFile = wal;
            read(db, wal);
        } else if (wal && dbFile && wal.name.toLowerCase() === `${dbFile.name.toLowerCase()}-wal`) {
            walFile = wal;
            dbFile = new File([dbFile], dbFile.name); // a new File, so Ask rebuilds with the log
            read(dbFile, wal);
        } else if (!vcards.length) {
            error = wal ? "That's only the -wal file. Drop chat.db with it." : "Nothing to read there. Drop chat.db.";
        }
    }

    function onDrop(e) {
        e.preventDefault();
        dragging = false;
        if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
    }
    function onDragOver(e) {
        if (![...(e.dataTransfer?.types ?? [])].includes("Files")) return;
        e.preventDefault();
        dragging = true;
    }

    function startDemo() {
        startOver();
        const made = makeDemo(now);
        data = made.data;
        cards = made.cards;
        demo = true;
    }

    function startOver() {
        demo = false;
        worker?.terminate();
        worker = null;
        data = null;
        cards = [];
        dbFile = null;
        walFile = null;
        busy = false;
        error = "";
        notice = "";
        selected = null;
    }

    // --- the numbers ----------------------------------------------------------
    const grouping = $derived(data ? groupPeople(data.handles, cards) : null);
    const ov = $derived(data ? overview(data, { now }) : null);
    const people = $derived(data && grouping ? perPerson(data, grouping.personOf, grouping.people.length) : []);
    const label = (i) => {
        const p = grouping.people[i];
        return p.named ? p.name : displayHandle(p.name);
    };
    const ranked = $derived(
        people
            .map((p, i) => ({ ...p, i }))
            .filter((p) => p.count > 0)
            .sort((a, b) => b.count - a.count),
    );
    const myReply = $derived(data ? overallReply(people) : null);
    const best = $derived(data ? longestStreak(people) : null);
    const goals = $derived(data && ov ? milestones(data, { now, perDay: ov.perDayPastYear }) : []);
    const named = $derived(grouping ? grouping.people.filter((p) => p.named).length : 0);

    let selected = $state(null);
    const chosen = $derived(ranked.find((p) => p.i === selected) ?? ranked[0] ?? null);

    // For Ask: names by handle key, and the picked person's keys.
    const namePairs = $derived(cards.flatMap((c) => c.keys.map((k) => [k, c.name])));
    const chosenKeys = $derived(chosen ? grouping.people[chosen.i].handles.map(handleKey) : []);

    // What the story reads its words from.
    const storySource = $derived(demo ? { demo: true, now } : dbFile ? { db: dbFile, wal: walFile } : null);

    let words = $state.raw(null);
    $effect(() => {
        if (!storySource) return;
        const w = openWords(storySource);
        words = w;
        return () => {
            w.close();
            words = null;
        };
    });

    // --- groups -------------------------------------------------------------------
    let groups = $state.raw([]);
    let selectedGroup = $state(null);
    $effect(() => {
        if (!words) return;
        words.ask("groups").then(
            (list) => (groups = list),
            () => {}, // the story says what went wrong
        );
        return () => {
            groups = [];
            selectedGroup = null;
        };
    });
    const group = $derived(groups.find((g) => g.id === selectedGroup) ?? groups[0] ?? null);

    /** Handle key → person, for the worker and for names. */
    const who = $derived(data && grouping ? data.handles.map((h, i) => [h.key, grouping.personOf[i]]) : []);
    const personAt = $derived(new Map(who));
    const nameOf = (p) => (p === ME ? "You" : grouping.people[p] ? label(p) : "Someone");
    /** For a picture without names, or of someone we only have a number for. */
    const safeNameOf = (p) => (p === ME ? "You" : "Someone");
    const pictureNameOf = (p) => (grouping.people[p]?.named ? nameOf(p) : safeNameOf(p));

    /** Its name, or who's in it: "Maya, Jordan + 2". */
    function groupLabel(g, name = nameOf) {
        if (g.name) return g.name;
        const names = [...new Set(g.members.map((k) => personAt.get(k)))].map(name);
        const short = names.slice(0, 2).map((n) => (/^\p{L}+ /u.test(n) ? n.split(" ")[0] : n));
        return short.join(", ") + (names.length > 2 ? ` + ${names.length - 2}` : "");
    }

    // For Ask: every chat of every group, under the name shown here.
    const groupNames = $derived(groups.flatMap((g) => g.chats.map((c) => [c, groupLabel(g)])));

    /** On the page everyone's named; in a picture, only when asked, and never by number. */
    function groupStory(awards, withNames, picture = false) {
        if (!withNames) return groupCards(awards, { nameOf: safeNameOf, now });
        const name = picture ? pictureNameOf : nameOf;
        const allNamed = group.name || group.members.every((k) => grouping.people[personAt.get(k)]?.named);
        return groupCards(awards, { nameOf: name, group: picture && !allNamed ? null : groupLabel(group), now });
    }

    // --- the conversation -------------------------------------------------------
    let conversation = $state(null);
    function readPerson(i, id = null) {
        conversation.open({ keys: grouping.people[i].handles.map(handleKey), name: label(i), id });
    }
    function readGroup(g, id = null) {
        conversation.open({ group: g.id, name: groupLabel(g), people: g.members.length + 1, labelOf: (key) => nameOf(personAt.get(key)), id });
    }
    // From one of Ask's messages: whoever its handle belongs to, or its group.
    function readMessage({ key, group, id }) {
        if (group !== undefined) return readGroup(groups.find((g) => g.id === group), id);
        const h = data.handles.findIndex((x) => x.key === key);
        if (h >= 0) readPerson(grouping.personOf[h], id);
    }

    // --- the year chart -------------------------------------------------------
    const W = 720;
    const H = 160;
    const scale = $derived(ov ? niceScale([0, Math.max(10, ...ov.byYear.map((y) => y.total))], 4) : null);
    const layout = $derived(ov ? bars(ov.byYear.map((y) => y.total), { width: W, height: H, max: scale.max, gap: 0.4 }) : []);
    const yTicks = $derived(scale ? axisTicks(scale, (v) => fmt.compact(v)) : []);
    const xTicks = $derived(
        ov
            ? ov.byYear.map((y, i) => ({ key: y.year, label: String(y.year), pct: ((i + 0.5) / ov.byYear.length) * 100, anchor: "middle" }))
            : [],
    );
    const scrub = $derived(
        ov
            ? ov.byYear.map((y, i) => ({
                  key: y.year,
                  pct: xPct(layout[i].x + layout[i].width / 2, W),
                  label: String(y.year),
                  readouts: [{ label: "Messages", value: fmt.int(y.total), colour: "var(--series-1)", yPct: yPct(layout[i].y, H) }],
              }))
            : [],
    );

    // /experiments/threadcount?demo opens on the sample, for sending to people.
    if (new URLSearchParams(window.location.search).has("demo")) startDemo();

    const pickerId = `${Math.random().toString(36).slice(2, 9)}-person`;
</script>

<svelte:head>
    <title>threadcount — Experiments — Max Eisen</title>
    <meta name="description" content="Your iMessage history in numbers, read from the Messages database on your Mac. Nothing is uploaded." />
    <meta name="robots" content="noindex" />
</svelte:head>

<SiteNav />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<main class="tc-page" class:dragging ondragover={onDragOver} ondragleave={(e) => e.currentTarget === e.target && (dragging = false)} ondrop={onDrop}>
    <p class="crumb"><a href="/experiments">← Experiments</a></p>
    <PageHeader
        kicker="Experiment"
        title="threadcount"
        subtitle="The story of you and the people you text, told by your own iMessage history. It's read right here in your browser and never uploaded."
    />

    <input
        bind:this={fileInput}
        hidden
        type="file"
        multiple
        onchange={(e) => {
            if (e.currentTarget.files?.length) addFiles(e.currentTarget.files);
            e.currentTarget.value = "";
        }}
    />

    {#if !data}
        {#if !busy}
            <section class="try surface" aria-label="Sample">
                <p><strong>Just looking?</strong> See the story of a made-up friendship first. No file needed.</p>
                <Button onclick={startDemo}>Try it with sample data</Button>
            </section>
        {/if}
        <div class="intro">
            <Card title="Get your messages file">
                <ol class="steps">
                    <li>On your Mac, open Finder, press <kbd>⇧⌘G</kbd> (Go → Go to Folder…), type <code>~/Library/Messages</code> and press Return.</li>
                    <li>
                        Select <code>chat.db</code>, plus <code>chat.db-wal</code> if it's there (it holds your newest messages). Copy them with <kbd>⌘C</kbd>, open
                        your Desktop, and paste with <kbd>⌘V</kbd>. <strong>Copy, don't drag:</strong> dragging moves Messages' own files.
                    </li>
                    <li>Drop the copies here. Once you're done, you can delete them.</li>
                </ol>
                <p class="hint">
                    If Finder won't open the folder, give Terminal Full Disk Access (System Settings → Privacy &amp; Security) and run
                    <code>cp ~/Library/Messages/chat.db* ~/Desktop/</code>.
                </p>
                <p class="hint">
                    Your Mac has your full history only if Messages in iCloud is on (Messages → Settings → iMessage) and has finished syncing.
                </p>
            </Card>

            <section class="drop surface" class:active={dragging} aria-label="Drop files">
                {#if busy}
                    <div class="busy" role="status" aria-live="polite">
                        <Spinner size={28} stroke={2} />
                        <p>{stage}…</p>
                    </div>
                {:else}
                    <p class="drop-title">Drop <code>chat.db</code> here</p>
                    <p class="hint">With <code>chat.db-wal</code>, and a contacts <code>.vcf</code> if you'd like names.</p>
                    <Button onclick={() => fileInput.click()}>Choose files</Button>
                    {#if error}<p class="error" role="alert">{error}</p>{/if}
                    {#if notice}<p class="hint" role="status">{notice}</p>{/if}
                {/if}
            </section>

            <Card title="Names (optional)">
                <p class="body">
                    The database knows phone numbers and emails, not names. For names, open Contacts, click any contact, press <kbd>⌘A</kbd>, then choose
                    File → Export → Export vCard… and drop the <code>.vcf</code> here too, now or after.
                </p>
                <p class="hint">
                    No Mac? An unencrypted iPhone backup made with Finder or iTunes holds the same database, named
                    <code>3d0d7e5fb2ce288813306e4d4636395e047a3d28</code> in the backup's <code>3d</code> folder. Drop that instead.
                </p>
            </Card>
        </div>
    {:else}
        <div class="toolbar">
            <p class="hint">
                {#if demo}<strong>Sample data: these people and messages are made up.</strong>{/if}
                {fmt.int(ov.total)} messages from {fmt.date(ov.first)} to {fmt.date(ov.last)}{named ? ` · ${fmt.int(named)} people named` : ""}.
                {#if notice}<span role="status">{notice}</span>{/if}
                {#if error}<span class="error" role="alert">{error}</span>{/if}
            </p>
            <div class="inline">
                {#if busy}<span class="hint busy-inline"><Spinner size={16} stroke={2} /> {stage}…</span>{/if}
                {#if demo}
                    <Button onclick={startOver}>Use my own messages</Button>
                {:else}
                    <Button variant="ghost" onclick={() => fileInput.click()}>{named ? "Replace names" : "Add names (.vcf)"}</Button>
                    <Button variant="ghost" onclick={startOver}>Start over</Button>
                {/if}
            </div>
        </div>

        {#if ov.total === 0}
            <Card><p class="card-empty">There are no messages in this file.</p></Card>
        {:else}
            {#if words}
                {#key words}
                    {#if chosen}
                        <StoryCard
                            title="Your story"
                            intro="You and {label(chosen.i)}, from the first message on."
                            play="Play the story"
                            pick="You and"
                            choices={ranked.map((p) => ({ value: p.i, label: label(p.i) }))}
                            selected={chosen.i}
                            onselect={(i) => (selected = i)}
                            subject={chosenKeys.join("\n")}
                            load={() => words.ask("story", { keys: chosenKeys, now })}
                            loadQuiz={() => words.ask("quiz", { keys: chosenKeys })}
                            toCards={(story, withNames) => storyCards(story, { name: withNames ? label(chosen.i) : null, now })}
                            namesLabel={grouping.people[chosen.i].named ? "Show their name" : null}
                            nameOf={(p) => (p === ME ? "You" : label(chosen.i))}
                            quizIntro="real messages between you and {label(chosen.i)}"
                            onread={() => readPerson(chosen.i)}
                        />
                    {/if}
                    {#if group}
                        <StoryCard
                            title="Group chats"
                            intro="The awards for {groupLabel(group)}: {fmt.int(group.count)} messages, {group.members.length + 1} people."
                            play="Play the awards"
                            pick="Group"
                            choices={groups.map((g) => ({ value: g.id, label: groupLabel(g) }))}
                            selected={group.id}
                            onselect={(id) => (selectedGroup = id)}
                            subject="{group.id}:{who.join()}"
                            load={() => words.ask("awards", { group: group.id, who, now })}
                            loadQuiz={() => words.ask("groupQuiz", { group: group.id, who })}
                            toCards={groupStory}
                            namesLabel="Show names"
                            {nameOf}
                            quizIntro="real messages from {groupLabel(group)}"
                            onread={() => readGroup(group)}
                        />
                    {/if}
                {/key}
            {/if}

            <section class="surface headline" aria-label="Totals">
                <StatGrid min={150}>
                    <Stat size="xl" label="Messages" value={fmt.int(ov.total)} note="Not counting tapbacks" />
                    <Stat size="lg" label="Sent" value={fmt.int(ov.sent)} note="{fmt.pct(ov.sent, ov.total)} of them" />
                    <Stat size="lg" label="Received" value={fmt.int(ov.received)} note="{fmt.pct(ov.received, ov.total)} of them" />
                    <Stat size="lg" label="Per day" value={fmt.perDay(ov.perDay)} note="{fmt.perDay(ov.perDayPastYear)} a day this past year" />
                </StatGrid>
                <div>
                    <div class="split" aria-hidden="true">
                        <span class="sent" style:flex-grow={ov.sent}></span>
                        <span class="received" style:flex-grow={ov.received}></span>
                    </div>
                    <ChartLegend
                        under
                        items={[
                            { label: "Sent", color: "var(--series-1)", mark: "box" },
                            { label: "Received", color: "var(--series-2)", mark: "box" },
                        ]}
                    />
                </div>
            </section>

            {#if !demo && words}
                <AskCard {words} onopen={readMessage} {dbFile} {walFile} names={namePairs} selectedKeys={chosenKeys} selectedLabel={chosen ? label(chosen.i) : ""}
                    {groupNames} groupChats={group?.chats ?? []} groupLabel={group ? groupLabel(group) : ""} labelOf={(key) => nameOf(personAt.get(key))} />
            {/if}

            <div class="grid">
                <Card title="By year">
                    {#snippet aside()}
                        <ChartLegend items={[{ label: "Messages", color: "var(--series-1)", mark: "box" }]} note="Last 5 years" />
                    {/snippet}
                    <ChartFrame height={170} {yTicks} {xTicks} {scrub} label="Messages per year for the last five years">
                        <Bars {layout} width={W} height={H} max={56} />
                    </ChartFrame>
                    <table class="years">
                        <thead><tr><th>Year</th><th>Sent</th><th>Received</th><th>Total</th></tr></thead>
                        <tbody>
                            {#each ov.byYear as y (y.year)}
                                <tr><td>{y.year}</td><td class="num">{fmt.int(y.sent)}</td><td class="num">{fmt.int(y.received)}</td><td class="num">{fmt.int(y.total)}</td></tr>
                            {/each}
                        </tbody>
                    </table>
                </Card>

                <Card title="Milestones">
                    <ol class="goals">
                        {#each goals as g (g.goal)}
                            <li class:reached={g.reached}>
                                <span class="goal num">{fmt.int(g.goal)}</span>
                                {#if g.reached}
                                    <span class="goal-note">Reached {fmt.date(g.date)}</span>
                                {:else}
                                    <span class="goal-note">
                                        Road to {fmt.compact(g.goal)}: {fmt.int(g.remaining)} to go{g.eta ? `, about ${fmt.monthYear(g.eta)} at this year's pace` : ""}
                                    </span>
                                    <span class="track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(g.progress * 100)} aria-label="Progress to {fmt.int(g.goal)}">
                                        <span style:width="{g.progress * 100}%"></span>
                                    </span>
                                {/if}
                            </li>
                        {/each}
                    </ol>
                </Card>

                <Card title="You">
                    <StatGrid min={140}>
                        <Stat
                            label="Your median reply time"
                            value={fmt.duration(myReply.median)}
                            note={myReply.count ? `Half of your ${fmt.int(myReply.count)} replies were faster` : "No replies to time"}
                        />
                        <Stat
                            label="Longest streak"
                            value={best ? `${fmt.int(best.streak.days)} day${best.streak.days === 1 ? "" : "s"}` : "—"}
                            note={best ? `With ${label(best.index)}, ${fmt.dateRange(best.streak.start, best.streak.end)}` : "No days you both texted"}
                        />
                        <Stat label="Busiest day" value={fmt.int(ov.busiest.count)} note="messages on {fmt.date(ov.busiest.date)}" />
                        <Stat label="Days you texted" value={fmt.int(ov.activeDays)} note="of {fmt.int(ov.days)} since your first message" />
                    </StatGrid>
                </Card>

                <Card title="One person">
                    {#if !chosen}
                        <p class="card-empty">No one-on-one conversations in this file.</p>
                    {:else}
                        <div class="picker">
                            <label for={pickerId}>Person</label>
                            <select id={pickerId} value={chosen.i} onchange={(e) => (selected = Number(e.currentTarget.value))}>
                                {#each ranked as p (p.i)}<option value={p.i}>{label(p.i)} · {fmt.int(p.count)}</option>{/each}
                            </select>
                        </div>
                        <StatGrid min={130}>
                            <Stat label="Messages" value={fmt.int(chosen.count)} note="{fmt.int(chosen.sent)} sent · {fmt.int(chosen.received)} received" />
                            <Stat label="Their median reply time" value={fmt.duration(chosen.theirReply.median)} note={chosen.theirReply.count ? `Over ${fmt.int(chosen.theirReply.count)} replies` : "Nothing to time"} />
                            <Stat label="Your median reply time" value={fmt.duration(chosen.myReply.median)} note={chosen.myReply.count ? `Over ${fmt.int(chosen.myReply.count)} replies` : "Nothing to time"} />
                            <Stat
                                label="Longest streak"
                                value={chosen.streak.days ? `${fmt.int(chosen.streak.days)} day${chosen.streak.days === 1 ? "" : "s"}` : "—"}
                                note={chosen.streak.days ? fmt.dateRange(chosen.streak.start, chosen.streak.end) : "No day you both texted"}
                            />
                            <Stat label="Since" value={fmt.date(chosen.first)} note="Last {fmt.date(chosen.last)}" />
                        </StatGrid>
                        <div class="read"><Button variant="ghost" onclick={() => readPerson(chosen.i)}>Read the conversation</Button></div>
                        {#if !named}<p class="hint">Add a contacts .vcf to see names here instead of numbers.</p>{/if}
                    {/if}
                </Card>
            </div>
        {/if}
    {/if}

    <Card title="How it works">
        <ul class="how">
            <li>Your Mac keeps your Messages history in one SQLite database, <code>chat.db</code>. This page reads it with a small SQLite reader written for it, in a background worker, and folds in <code>chat.db-wal</code> (writes Messages hasn't merged into the main file yet) so the newest messages count.</li>
            <li>Every message anyone sent counts, in group chats too. Tapbacks and group events (renames, people joining) don't.</li>
            <li>Streaks and reply times only look at one-on-one conversations. A <strong>streak</strong> is a run of calendar days on which you both sent something. A <strong>reply time</strong> runs from someone's last message to the next one from the other side, counted only if it's within a day: a longer gap is a new conversation, not a slow reply. It's shown as a median, so a few very slow replies don't skew it.</li>
            <li>The <strong>story</strong> reads one person's messages in a second worker, and so does the <strong>conversation</strong> view, which shows every one-on-one message with them, or every message in a group. Photos and files are noted but not shown, because they aren't in this database. A conversation starts after eight quiet hours. A laugh counts for whoever wrote the message just before it. “Your dialect” is words and phrases you've both used, at least five times as often as in your other one-on-one chats. A Haha tapback counts as a laugh.</li>
            <li><strong>Group awards</strong> count everyone, you included. Reacting to your own message doesn't count. The Conversation Killer and the 2am Texter go by share of each person's own messages (30 or more), so they don't just go to whoever talks most. A group that Messages keeps as several chats is joined up when they share an ID, or the same people and name. A shared picture is drawn in this tab, and leaves out names and message text unless you add them.</li>
            <li>An iMessage and an SMS thread with the same number count as one person, and a contacts file merges each person's numbers and emails.</li>
            <li><strong>Ask</strong> builds a plain table of your messages in this tab, with SQLite (compiled to WebAssembly), and sends only your question to OpenAI, which writes a query for that table. The query runs here, and you can read and change it. If it fails, the error goes back once for a fix.</li>
        </ul>
        <p class="caveat">The file stays in this tab: nothing from it is sent anywhere (Ask sends only what you type), and closing the tab forgets it. Why not an iPhone Shortcut? iOS gives Shortcuts only a capped search of Messages (about 500 results), not your history.</p>
    </Card>
    {#if words}<Conversation bind:this={conversation} {words} />{/if}
</main>

<style>
    .tc-page {
        max-width: var(--page-max, 1120px);
        margin: 0 auto;
        padding: var(--space-6) var(--page-gutter) var(--space-8);
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
    }
    .tc-page :global(.page-header) { margin-bottom: 0; }
    .crumb { margin: 0; font-size: var(--font-xs); }
    .crumb a { color: var(--text-2); }
    .crumb a:hover { color: var(--text-strong); }

    code, kbd { font-family: var(--font-mono); font-size: 0.92em; overflow-wrap: anywhere; }
    kbd { padding: 0 4px; border: 1px solid var(--border-strong); border-radius: 4px; background: var(--surface-2); }
    .hint { margin: 0; font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }
    .body { margin: 0 0 var(--space-3); font-size: var(--font-sm); line-height: var(--leading); color: var(--text); }
    .error { margin: 0; font-size: var(--font-xs); color: var(--tone-bad); }
    .inline { display: flex; gap: var(--space-2); flex-wrap: wrap; align-items: center; }

    /* --- before a file --- */
    .try {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3) var(--space-5);
        flex-wrap: wrap;
        padding: var(--space-4) var(--space-5);
        border-radius: var(--radius-lg);
    }
    .try p { margin: 0; font-size: var(--font-sm); line-height: var(--leading); color: var(--text); }
    .intro {
        display: grid;
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
        gap: var(--space-5);
        align-items: start;
    }
    .intro > :global(:first-child) { grid-row: span 2; }
    .steps {
        margin: 0 0 var(--space-4);
        padding-left: 1.3em;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        font-size: var(--font-sm);
        line-height: var(--leading);
        color: var(--text);
    }
    .steps + .hint { margin-bottom: var(--space-2); }

    .drop {
        min-height: 14rem;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-3);
        padding: var(--space-5);
        text-align: center;
        border: 1.5px dashed var(--border-strong);
        border-radius: var(--radius-lg);
        transition: border-color var(--dur-fast) var(--ease), background var(--dur-fast) var(--ease);
    }
    .drop.active, .dragging .drop { border-color: var(--accent); background: var(--accent-soft); }
    .drop-title { margin: 0; font-size: var(--font-lg); font-weight: var(--weight-semibold); color: var(--text-strong); }
    .busy { display: flex; flex-direction: column; align-items: center; gap: var(--space-3); color: var(--text-2); font-size: var(--font-sm); }
    .busy p { margin: 0; }

    /* --- results --- */
    .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        flex-wrap: wrap;
    }
    .toolbar .hint { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3); }
    .busy-inline { display: inline-flex; align-items: center; gap: var(--space-2); }

    .headline { padding: var(--space-5); border-radius: var(--radius-lg); display: flex; flex-direction: column; gap: var(--space-4); }
    .split { display: flex; height: 6px; border-radius: var(--radius-pill); overflow: hidden; gap: 2px; }
    .split .sent { background: var(--series-1); }
    .split .received { background: var(--series-2); }

    .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-5);
        align-items: start;
    }

    .years { width: 100%; margin-top: var(--space-4); border-collapse: collapse; font-size: var(--font-xs); }
    .years th { text-align: right; font-weight: var(--weight-medium); color: var(--text-3); padding: var(--space-1) 0; }
    .years th:first-child, .years td:first-child { text-align: left; }
    .years td { text-align: right; padding: var(--space-1) 0; border-top: 1px solid var(--border); color: var(--text); }

    .goals { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; }
    .goals li {
        display: grid;
        grid-template-columns: 6rem minmax(0, 1fr);
        gap: var(--space-1) var(--space-3);
        align-items: baseline;
        padding: var(--space-3) 0;
        border-top: 1px solid var(--border);
    }
    .goals li:first-child { border-top: 0; padding-top: 0; }
    .goal { font-weight: var(--weight-semibold); color: var(--text-strong); }
    .reached .goal { color: var(--text-2); }
    .goal-note { font-size: var(--font-xs); color: var(--text-2); }
    .track { grid-column: 2; height: 6px; border-radius: var(--radius-pill); background: var(--surface-2); overflow: hidden; }
    .track span { display: block; height: 100%; background: var(--series-1); border-radius: inherit; }

    .picker { display: flex; align-items: center; gap: var(--space-3); margin-bottom: var(--space-4); }
    .picker label { font-size: var(--font-xs); font-weight: var(--weight-medium); color: var(--text-2); }
    select {
        flex: 1 1 auto;
        min-width: 0;
        height: 40px;
        padding: 0 var(--space-3);
        border: 1px solid var(--border-strong);
        border-radius: var(--radius);
        background: var(--bg);
        color: var(--text-strong);
        font: inherit;
        font-size: var(--font-sm);
    }
    select:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .read { margin-top: var(--space-4); }
    .picker ~ .hint { margin-top: var(--space-4); }

    .how { margin: 0; padding-left: 1.2em; display: flex; flex-direction: column; gap: var(--space-2); font-size: var(--font-sm); line-height: var(--leading); color: var(--text); max-width: 72ch; }
    .caveat { margin: var(--space-4) 0 0; max-width: 72ch; font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }

    @media (max-width: 860px) {
        .intro, .grid { grid-template-columns: minmax(0, 1fr); }
        .intro > :global(:first-child) { grid-row: auto; }
    }
</style>
