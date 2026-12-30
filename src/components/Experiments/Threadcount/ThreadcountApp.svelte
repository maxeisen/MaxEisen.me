<!--
    threadcount. The file is never uploaded: a worker reads it into memory
    (lib/reader.worker.js), and everything shown is worked out here from the
    arrays it hands back (lib/stats.js). "Open on my phone" sends what was
    read, encrypted so only the phone can open it (lib/handoff.js).

    Before a file: GetStarted. After: four tabs. A tab's contents are made on
    the first visit and then kept, so a story or an answer is still there
    when you come back.
-->
<script>
    import { getContext } from "svelte";
    import PageHeader from "../../../lib/ui/PageHeader.svelte";
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Stat from "../../../lib/ui/Stat.svelte";
    import StatGrid from "../../../lib/ui/StatGrid.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import ChartFrame from "../../Activity/charts/ChartFrame.svelte";
    import Bars from "../../Activity/charts/Bars.svelte";
    import { axisTicks, bars, niceScale, xPct, yPct } from "../../Activity/lib/chart.js";
    import { overview, perPerson, overallReply, longestStreak, milestones } from "./lib/stats.js";
    import { parseVcards, groupPeople } from "./lib/vcard.js";
    import { displayHandle } from "./lib/handles.js";
    import { sortFiles, bytesOf } from "./lib/files.js";
    import { dropped, picked } from "./lib/folders.js";
    import { folder } from "./lib/folder.svelte.js";
    import { contactCards } from "./lib/contactsDb.js";
    import { handleKey } from "./lib/handles.js";
    import Tabs from "../../../lib/ui/Tabs.svelte";
    import GetStarted from "./GetStarted.svelte";
    import NamesHelp from "./NamesHelp.svelte";
    import ToPhone from "./ToPhone.svelte";
    import * as handoff from "./lib/handoff.js";
    import { deviceOf } from "./lib/device.js";
    import AskCard from "./AskCard.svelte";
    import StoryCard from "./StoryCard.svelte";
    import { storyCards } from "./lib/storyCards.js";
    import { groupCards } from "./lib/groupCards.js";
    import { ME } from "./lib/group.js";
    import Conversation from "./Conversation.svelte";
    import { openWords } from "./lib/words.js";
    import { makeDemo } from "./lib/demo.js";
    import * as fmt from "./lib/format.js";

    const modal = getContext("simple-modal");

    // --- reading --------------------------------------------------------------
    let data = $state.raw(null);
    let cards = $state.raw([]);
    let busy = $state(false);
    let stage = $state("");
    let error = $state("");
    let notice = $state("");
    let dragging = $state(false);
    let fileInput = $state(null);
    let folderInput = $state(null);

    // The files' bytes, kept because the originals may change, or a File if
    // the database is very large (lib/reader.worker.js).
    let dbFile = $state.raw(null);
    let walFile = $state.raw(null);
    let dbName = "";
    let worker = null;
    let demo = $state(false); // showing made-up messages (lib/demo.js)
    const now = Date.now();

    function read(db, wal, name = db.name, from = null) {
        worker?.terminate();
        worker = new Worker(new URL("./lib/reader.worker.js", import.meta.url), { type: "module" });
        busy = true;
        error = "";
        stage = "Opening the file";
        worker.onmessage = ({ data: msg }) => {
            if (msg.type === "stage") stage = msg.stage;
            else {
                if (msg.type === "done") {
                    data = msg.result;
                    dbFile = msg.db ?? new File([db], name); // a new one each time, so Ask rebuilds
                    walFile = msg.wal;
                    if (msg.cards) cards = msg.cards;
                    dbName = name;
                    folder.open = from;
                    folder.blocked = false;
                }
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
        const { db, wal, vcards, books, folder: from } = sortFiles([...list]);
        if (demo) startOver(); // real files never mix with made-up ones
        error = "";
        notice = "";
        if (vcards.length || books.length) {
            try {
                const texts = await Promise.all(vcards.map((f) => f.text()));
                const read = await Promise.all(books.map(async (b) => ({ bytes: await bytesOf(b.db), wal: await bytesOf(b.wal) })));
                const found = [...texts.flatMap(parseVcards), ...contactCards(read)];
                if (found.length) cards = found;
                notice = found.length ? `Read ${fmt.int(found.length)} contact${found.length === 1 ? "" : "s"}.` : "There were no contacts with a phone number or email in there.";
            } catch {
                notice = "Your browser couldn't read those contacts. Try exporting them instead: Add names → Other ways.";
            }
        }
        if (db) {
            read(db, wal, db.name, from);
        } else if (wal && dbFile && wal.name.toLowerCase() === `${dbName.toLowerCase()}-wal`) {
            read(dbFile, wal, dbName, folder.open);
        } else if (!vcards.length && !books.length) {
            error = wal ? "That's only the -wal file. Add chat.db with it." : "Nothing to read there. Choose chat.db, or an iPhone backup's folder.";
        }
    }

    function onDrop(e) {
        if (![...(e.dataTransfer?.types ?? [])].includes("Files")) return;
        e.preventDefault();
        dragging = false;
        modal.close();
        dropped(e.dataTransfer).then(addFiles, () => (error = "Your browser couldn't read that folder."));
    }
    function onDragOver(e) {
        if (![...(e.dataTransfer?.types ?? [])].includes("Files")) return;
        e.preventDefault();
        dragging = true;
    }

    // --- on a phone, from a computer ------------------------------------------
    const onPhone = deviceOf(navigator) === "phone";
    const received = $derived(!!dbFile?.packed);

    function sendToPhone() {
        const makePack = () => words.ask("pack", { data, cards: $state.snapshot(cards) });
        modal.open(ToPhone, { makePack }, { label: "Open on my phone", styleWindow: { width: "min(26rem, 100%)" } });
    }

    async function fromComputer() {
        const secret = handoff.scannedKey();
        if (!secret && !onPhone) return;
        let failed = "";
        if (secret) {
            busy = true;
            stage = "Getting your messages";
            try {
                const bytes = await handoff.receive(secret, { onProgress: (s) => (stage = `Getting your messages (${Math.round(s * 100)}%)`) });
                const saved = await handoff.keep(bytes);
                handoff.forget(secret);
                handoff.clearScanned();
                if (!saved) notice = "Your browser won't keep these here, so you'll need a new code next time.";
                return read({ packed: bytes }, null, "phone");
            } catch (err) {
                handoff.clearScanned();
                busy = false;
                failed = err instanceof handoff.HandoffError ? err.message : "Couldn't open your messages here. Make a new code on your computer.";
            }
        }
        // Nothing new: whatever was kept from last time.
        const bytes = await handoff.load();
        if (bytes && !data && !busy) read({ packed: bytes }, null, "phone");
        if (failed) error = failed;
    }

    async function removeFromPhone() {
        if (!window.confirm("Remove your messages from this phone? You'll need a new code from your computer to get them back.")) return;
        if (await handoff.drop()) startOver();
        else error = "Couldn't remove them. Clear this site's data in your browser's settings.";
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
        folder.open = null;
        folder.blocked = false;
        busy = false;
        error = "";
        notice = "";
        selected = null;
        tab = "overview";
        visited = { overview: true };
    }

    function chooseNames() {
        modal.open(NamesHelp, { onfolder: () => { modal.close(); folderInput.click(); }, onfile: () => { modal.close(); fileInput.click(); } }, { label: "Add names", styleWindow: { width: "min(28rem, 100%)" } });
    }

    // --- tabs -------------------------------------------------------------------
    let tab = $state("overview");
    let visited = $state.raw({ overview: true });
    const tabs = $derived([
        { key: "overview", label: "Overview" },
        ...(chosen ? [{ key: "people", label: "People" }] : []),
        ...(group ? [{ key: "groups", label: "Groups" }] : []),
        ...(demo ? [] : [{ key: "ask", label: "Ask" }]),
    ]);
    $effect(() => {
        if (!visited[tab]) visited = { ...visited, [tab]: true };
    });
    function showPerson(i) {
        selected = i;
        tab = "people";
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

    const allNamed = (g) => g.members.every((k) => grouping.people[personAt.get(k)]?.named);

    /** On the page everyone's named; in a picture, only when asked, and never by number. */
    function groupStory(awards, withNames, picture = false) {
        if (!withNames) return groupCards(awards, { nameOf: safeNameOf, now });
        const name = picture ? pictureNameOf : nameOf;
        return groupCards(awards, { nameOf: name, group: picture && !group.name && !allNamed(group) ? null : groupLabel(group), now });
    }

    // --- the keepsake -------------------------------------------------------------
    async function opening(what, nameOfKey) {
        const list = await words.ask("opening", what);
        return list.length ? { date: fmt.date(list[0].ms), messages: list.map((m) => ({ mine: m.mine, text: m.text, who: m.mine ? null : nameOfKey(m.key) })) } : null;
    }

    // --- the conversation -------------------------------------------------------
    const talk = (name, props) =>
        modal.open(Conversation, { words, name, canAdd: !demo && !onPhone && !received, ...props }, { label: `Conversation with ${name}`, flush: true, styleWindow: { width: "min(46rem, 100%)", height: "60rem" } });
    function readPerson(i, { id = null, onback = null } = {}) {
        talk(label(i), { keys: grouping.people[i].handles.map(handleKey), id, onback });
    }
    function readGroup(g, { id = null, onback = null } = {}) {
        talk(groupLabel(g), { group: g.id, people: g.members.length + 1, labelOf: (key) => nameOf(personAt.get(key)), id, onback });
    }
    // From one of Ask's messages: whoever its handle belongs to, or its group.
    function readMessage({ key, group, id }) {
        if (group !== undefined) return readGroup(groups.find((g) => g.id === group), { id });
        const h = data.handles.findIndex((x) => x.key === key);
        if (h >= 0) readPerson(grouping.personOf[h], { id });
    }

    const days = (n) => `${fmt.int(n)} day${n === 1 ? "" : "s"}`;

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
                  readouts: [
                      { label: "Messages", value: fmt.int(y.total), colour: "var(--series-1)", yPct: yPct(layout[i].y, H) },
                      { label: "Sent", value: fmt.int(y.sent) },
                      { label: "Received", value: fmt.int(y.received) },
                  ],
              }))
            : [],
    );

    // /threadcount?demo opens on the sample, for sending to people.
    if (new URLSearchParams(window.location.search).has("demo")) startDemo();
    else fromComputer();
</script>

<svelte:window ondragover={onDragOver} ondragleave={(e) => !e.relatedTarget && (dragging = false)} ondrop={onDrop} />

<main class="tc-page" class:dragging>
    <PageHeader
        kicker={demo ? "Sample data" : null}
        title="threadcount"
        subtitle={data
            ? `${fmt.int(ov.total)} ${demo ? "made-up " : ""}messages, ${fmt.date(ov.first)} to ${fmt.date(ov.last)}`
            : "The story of you and the people you text, from your own iMessage history. It's read in your browser, never on a server."}
        aside={data ? fileActions : null}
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

    <input
        bind:this={folderInput}
        hidden
        type="file"
        webkitdirectory
        onchange={(e) => {
            if (e.currentTarget.files?.length) addFiles(picked(e.currentTarget.files));
            e.currentTarget.value = "";
        }}
    />

    {#snippet fileActions()}
        <div class="inline">
            {#if busy}<span class="hint busy-inline"><Spinner size={16} stroke={2} /> {stage}…</span>{/if}
            {#if demo}
                <Button onclick={startOver}>Use my own messages</Button>
            {:else}
                {#if received}
                    <Button variant="ghost" onclick={removeFromPhone}>Remove from this phone</Button>
                {:else}
                    <Button variant={named ? "ghost" : "primary"} onclick={chooseNames}>{named ? "Replace names" : "Add names"}</Button>
                    {#if words && !onPhone}<Button variant={named ? "primary" : "ghost"} onclick={sendToPhone}>Open on my phone</Button>{/if}
                    <Button variant="ghost" onclick={startOver}>Start over</Button>
                {/if}
            {/if}
        </div>
    {/snippet}

    {#if !data}
        <GetStarted {busy} {stage} {error} {notice} onchoose={() => fileInput.click()} ondemo={startDemo} />
    {:else}
        {#if notice}<p class="hint" role="status">{notice}</p>{/if}
        {#if error}<p class="error" role="alert">{error}</p>{/if}

        {#if ov.total === 0}
            <Card><p class="card-empty">There are no messages in this file.</p></Card>
        {:else}
            <Tabs {tabs} bind:active={tab} id="tc" label="Your messages" />

            <div role="tabpanel" id="tc-panel-overview" aria-labelledby="tc-tab-overview" class="grid" hidden={tab !== "overview"}>
                <Card
                    title="Totals"
                    class="wide"
                    info={{
                        body: ["Every message counts, group chats included. Tapbacks and group events (renames, people joining) don't."],
                        terms: [
                            { term: "Reply time", definition: "From someone's last message to the next one back, one-on-one. Gaps over a day are a new conversation, not a slow reply." },
                            { term: "Median", definition: "Half of replies were faster, half slower." },
                            { term: "Streak", definition: "Days in a row on which you both sent something." },
                        ],
                    }}
                >
                    <StatGrid min={150}>
                        <Stat size="lg" label="Messages" value={fmt.int(ov.total)} note="{fmt.perDay(ov.perDay)} a day" />
                        <Stat size="lg" label="Sent" value={fmt.int(ov.sent)} note={fmt.pct(ov.sent, ov.total)} />
                        <Stat size="lg" label="Received" value={fmt.int(ov.received)} note={fmt.pct(ov.received, ov.total)} />
                        <Stat size="lg" label="Your median reply time" value={fmt.duration(myReply.median)} note={myReply.count ? `Over ${fmt.int(myReply.count)} replies` : "No replies to time"} />
                    </StatGrid>
                    <div class="more"><StatGrid min={150}>
                        <Stat label="Longest streak" value={best ? days(best.streak.days) : "—"} note={best ? `With ${label(best.index)}` : null} />
                        <Stat label="Busiest day" value={fmt.int(ov.busiest.count)} note={fmt.date(ov.busiest.date)} />
                        <Stat label="Days you texted" value={fmt.int(ov.activeDays)} note="of {fmt.int(ov.days)}" />
                        <Stat label="Past year" value={fmt.perDay(ov.perDayPastYear)} note="messages a day" />
                    </StatGrid></div>
                </Card>

                {#if ranked.length}
                    <Card title="Who you text most">
                        <ol class="top">
                            {#each ranked.slice(0, 5) as p (p.i)}
                                <li>
                                    <button type="button" onclick={() => showPerson(p.i)}>
                                        <span class="name">{label(p.i)}</span>
                                        <span class="num">{fmt.int(p.count)}</span>
                                        <span class="bar" aria-hidden="true"><span style:width="{(p.count / ranked[0].count) * 100}%"></span></span>
                                    </button>
                                </li>
                            {/each}
                        </ol>
                    </Card>
                {/if}

                <Card title="By year">
                    <ChartFrame height={170} {yTicks} {xTicks} {scrub} label="Messages per year for the last five years">
                        <Bars {layout} width={W} height={H} max={56} />
                    </ChartFrame>
                </Card>

                <Card title="Milestones" class="wide">
                    <ol class="goals">
                        {#each goals as g (g.goal)}
                            <li class:reached={g.reached}>
                                <span class="goal num">{fmt.int(g.goal)}</span>
                                {#if g.reached}
                                    <span class="goal-note">Reached {fmt.date(g.date)}</span>
                                {:else}
                                    <span class="goal-note">{fmt.int(g.remaining)} to go{g.eta ? `, about ${fmt.monthYear(g.eta)}` : ""}</span>
                                    <span class="track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(g.progress * 100)} aria-label="Progress to {fmt.int(g.goal)}">
                                        <span style:width="{g.progress * 100}%"></span>
                                    </span>
                                {/if}
                            </li>
                        {/each}
                    </ol>
                </Card>
            </div>

            {#if words}
                {#key words}
                    <div role="tabpanel" id="tc-panel-people" aria-labelledby="tc-tab-people" hidden={tab !== "people"}>
                        {#if chosen && visited.people}
                            <StoryCard
                                title="Your story"
                                info={{
                                    body: ["One-on-one messages only. A conversation starts after eight quiet hours, and a laugh counts for whoever wrote the message before it."],
                                    terms: [{ term: "Your dialect", definition: "Words you both use at least five times as often as in your other chats." }],
                                }}
                                play="Play the story"
                                pick="Person"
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
                                onread={(at) => readPerson(chosen.i, at)}
                                titleOf={(withNames) => (withNames ? `You and ${label(chosen.i)}` : "The two of us")}
                                openingOf={() => opening({ keys: chosenKeys }, () => null)}
                            >
                                {#snippet stats()}
                                    <StatGrid min={130}>
                                        <Stat label="Messages" value={fmt.int(chosen.count)} note="{fmt.int(chosen.sent)} sent · {fmt.int(chosen.received)} received" />
                                        <Stat label="Their median reply" value={fmt.duration(chosen.theirReply.median)} />
                                        <Stat label="Your median reply" value={fmt.duration(chosen.myReply.median)} />
                                        <Stat label="Longest streak" value={chosen.streak.days ? days(chosen.streak.days) : "—"} note={chosen.streak.days ? fmt.dateRange(chosen.streak.start, chosen.streak.end) : null} />
                                    </StatGrid>
                                {/snippet}
                            </StoryCard>
                        {/if}
                    </div>
                    <div role="tabpanel" id="tc-panel-groups" aria-labelledby="tc-tab-groups" hidden={tab !== "groups"}>
                        {#if group && visited.groups}
                            <StoryCard
                                title="Group awards"
                                info={{ body: ["Everyone counts, you included. Reacting to your own message doesn't. The Conversation Killer and the 2am Texter go by share of each person's own messages, so they don't just go to whoever talks most."] }}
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
                                onread={(at) => readGroup(group, at)}
                                titleOf={(withNames) => (withNames && (group.name || allNamed(group)) ? groupLabel(group) : "Our group chat")}
                                openingOf={(withNames) => opening({ group: group.id }, (key) => (withNames ? pictureNameOf(personAt.get(key)) : null))}
                            >
                                {#snippet stats()}
                                    <StatGrid min={130}>
                                        <Stat label="Messages" value={fmt.int(group.count)} />
                                        <Stat label="People" value={fmt.int(group.members.length + 1)} note="You included" />
                                    </StatGrid>
                                {/snippet}
                            </StoryCard>
                        {/if}
                    </div>
                {/key}
            {/if}

            <div role="tabpanel" id="tc-panel-ask" aria-labelledby="tc-tab-ask" hidden={tab !== "ask"}>
                {#if !demo && words && visited.ask}
                    <AskCard {words} onopen={readMessage} {dbFile} {walFile} names={namePairs} selectedKeys={chosenKeys} selectedLabel={chosen ? label(chosen.i) : ""}
                        {groupNames} groupChats={group?.chats ?? []} groupLabel={group ? groupLabel(group) : ""} labelOf={(key) => nameOf(personAt.get(key))} />
                {/if}
            </div>
        {/if}
    {/if}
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

    .hint { margin: 0; font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }
    .error { margin: 0; font-size: var(--font-xs); color: var(--tone-bad); }
    .inline { display: flex; gap: var(--space-2); flex-wrap: wrap; align-items: center; }

    .dragging { outline: 2px dashed var(--accent); outline-offset: -8px; }
    [hidden] { display: none; }
    .busy-inline { display: inline-flex; align-items: center; gap: var(--space-2); }

    .grid:not([hidden]) {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-5);
        align-items: start;
    }

    .grid > :global(.wide) { grid-column: 1 / -1; }

    .more { margin-top: var(--space-5); }
    .top { margin: 0; padding: 0; list-style: none; }
    .top button { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-1) var(--space-3); width: 100%; padding: var(--space-2); border: 0; border-radius: var(--radius); background: none; color: var(--text); font: inherit; font-size: var(--font-sm); text-align: left; cursor: pointer; }
    .top button:hover { background: var(--surface-2); }
    .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-strong); }
    .bar { grid-column: 1 / -1; height: 4px; border-radius: var(--radius-pill); background: var(--surface-2); overflow: hidden; }
    .bar span { display: block; height: 100%; border-radius: inherit; background: var(--series-1); }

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

    @media (max-width: 860px) {
        .grid:not([hidden]) { grid-template-columns: minmax(0, 1fr); }
    }
</style>
