<!--
    threadcount's "Ask": a question in English → SQL (written by OpenAI, via
    netlify/functions/threadcount.js) → run here, on the user's messages, by
    SQLite in a worker (lib/query.worker.js).

    Only the question leaves the browser. The SQL comes back, runs in the
    worker, and the answer is shown here; the user can read and edit the SQL
    and run it again without asking again.

    Props
      dbFile, walFile  what was dropped (the worker reads them itself)
      names            [handleKey, name] pairs from a contacts file
      selectedKeys     handle keys of the person picked under "One person"
      selectedLabel    their name or number, for the hint
      groupNames       [chat_id, name] for every group, as the page names it
      groupChats       chat ids of the group picked under "Group chats"
      groupLabel       its name, for the hint
      labelOf          (handle key) => a name, for tapbacks
      words, onopen    passed on to AnswerView, for "See in conversation"
-->
<script>
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import AnswerView from "./AnswerView.svelte";

    let { words, onopen, dbFile, walFile = null, names = [], selectedKeys = [], selectedLabel = "", groupNames = [], groupChats = [], groupLabel = "", labelOf } = $props();

    const ENDPOINT = "/.netlify/functions/threadcount";
    const STORAGE_KEY = "threadcount-password";
    const EXAMPLES = $derived([
        ...(selectedLabel ? ["The first 10 messages with this person", "How many times have I said “love” to this person?"] : []),
        ...(groupLabel ? ["Who talks most in this group?", "The most-reacted messages in this group"] : []),
        "Who did I text most this year?",
        "What hour of the day do I text the most?",
        "The longest messages I've ever sent",
        "Who gets the most Haha tapbacks in my group chats?",
        "A random sweet message someone sent me",
    ]);

    // --- access ---------------------------------------------------------------
    const saved = () => {
        try {
            return sessionStorage.getItem(STORAGE_KEY);
        } catch {
            return null;
        }
    };
    let password = $state(saved());
    let passwordInput = $state("");
    let unlocking = $state(false);
    let unlockError = $state("");
    let questionsLeft = $state(null);

    async function checkPassword(pw) {
        const res = await fetch(ENDPOINT, { headers: { "x-threadcount-password": pw } });
        if (res.ok) {
            const body = await res.json();
            questionsLeft = body.questionsLeft;
            if (body.paused) notice = "Asking is switched off for now.";
        }
        return res.status;
    }

    async function unlock(e) {
        e.preventDefault();
        if (unlocking || !passwordInput) return;
        unlocking = true;
        unlockError = "";
        try {
            const status = await checkPassword(passwordInput);
            if (status === 200) {
                password = passwordInput;
                passwordInput = "";
                try {
                    sessionStorage.setItem(STORAGE_KEY, password);
                } catch {
                    /* private mode: it lasts for this page */
                }
                prepare();
            } else unlockError = status === 401 ? "Wrong password." : "Couldn't check the password. Try again.";
        } catch {
            unlockError = "Couldn't reach the server. Try again.";
        }
        unlocking = false;
    }

    function lock() {
        password = null;
        try {
            sessionStorage.removeItem(STORAGE_KEY);
        } catch {
            /* nothing saved */
        }
    }

    // A password saved from earlier in this tab: check it still works.
    if (password) checkPassword(password).then((status) => status === 401 && lock()).catch(() => {});

    // --- the query worker -------------------------------------------------------
    let worker = null;
    let loading = null; // Promise while loading, resolved once ready
    let loadedFrom = null;
    let stage = $state("");
    let preparing = $state(false);
    let ready = $state(false);
    let loadError = $state("");
    let nextId = 0;
    const pending = new Map();

    function prepare() {
        if (loading && loadedFrom === dbFile) return loading;
        worker?.terminate();
        ready = false;
        preparing = true;
        loadError = "";
        loadedFrom = dbFile;
        worker = new Worker(new URL("./lib/query.worker.js", import.meta.url), { type: "module" });
        loading = new Promise((resolve, reject) => {
            worker.onmessage = ({ data: msg }) => {
                if (msg.type === "stage") stage = msg.stage;
                else if (msg.type === "ready") {
                    ready = true;
                    preparing = false;
                    resolve();
                } else if (msg.type === "error") {
                    loadError = msg.message;
                    preparing = false;
                    reject(new Error(msg.message));
                } else if (msg.id !== undefined) {
                    const p = pending.get(msg.id);
                    pending.delete(msg.id);
                    if (msg.type === "result") p?.resolve(msg);
                    else p?.reject(new Error(msg.message));
                }
            };
            worker.onerror = () => {
                preparing = false;
                loadError = "This browser couldn't start SQLite. Try a recent Chrome, Safari or Firefox.";
                reject(new Error(loadError));
            };
        });
        loading.catch(() => {
            loading = null;
        });
        worker.postMessage({ type: "load", db: dbFile, wal: walFile, names: $state.snapshot(names), groups: $state.snapshot(groupNames) });
        return loading;
    }

    // Names can arrive after the tables are built.
    $effect(() => {
        const pairs = $state.snapshot(names);
        const groups = $state.snapshot(groupNames);
        if (ready) worker?.postMessage({ type: "names", names: pairs, groups });
    });

    // A new file: the old tables are for the old one.
    $effect(() => {
        if (dbFile !== loadedFrom && loading) {
            worker?.terminate();
            worker = null;
            loading = null;
            ready = false;
            preparing = false;
        }
    });

    $effect(() => () => worker?.terminate());

    function runSql(text) {
        const id = nextId++;
        return new Promise((resolve, reject) => {
            pending.set(id, { resolve, reject });
            worker.postMessage({ type: "run", id, sql: text, selected: $state.snapshot(selectedKeys), selectedChats: $state.snapshot(groupChats) });
        });
    }

    // --- asking -----------------------------------------------------------------
    let question = $state("");
    let asking = $state(false);
    let notice = $state("");
    let explanation = $state("");
    let sql = $state("");
    let modelSql = $state(""); // what the model wrote, to tell when it's been edited
    let result = $state.raw(null);
    let runError = $state("");
    let answered = $state(""); // the question the answer is to
    let recent = $state.raw([]); // { q, sql, explanation }, newest first, for this visit

    async function writeSql(q, retry = null) {
        const res = await fetch(ENDPOINT, {
            method: "POST",
            headers: { "content-type": "application/json", "x-threadcount-password": password },
            body: JSON.stringify({ question: q, today: localDate(), hasSelected: selectedKeys.length > 0, hasGroup: groupChats.length > 0, retry }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.status === 401) {
            lock();
            throw new Error("That password stopped working. Enter it again.");
        }
        if (res.status === 429) throw new Error("Today's questions are used up. Try again tomorrow.");
        if (res.status === 503) throw new Error(body.error === "paused" ? "Asking is switched off for now." : "Asking isn't set up on this site.");
        if (!res.ok) throw new Error("Couldn't turn that into a query. Try asking another way.");
        if (typeof body.questionsLeft === "number") questionsLeft = body.questionsLeft;
        return body;
    }

    async function ask(e) {
        e?.preventDefault();
        const q = question.trim();
        if (!q || asking) return;
        asking = true;
        notice = "";
        result = null;
        runError = "";
        explanation = "";
        sql = modelSql = "";
        answered = q;
        try {
            const [reply] = await Promise.all([writeSql(q), prepare()]);
            explanation = reply.explanation;
            sql = modelSql = reply.sql;
            if (!sql) return;
            try {
                result = await runSql(sql);
            } catch (err) {
                // One retry: the model sees SQLite's error and fixes its query.
                const fixed = await writeSql(q, { sql, error: err.message });
                explanation = fixed.explanation;
                sql = modelSql = fixed.sql;
                if (sql) result = await runSql(sql);
            }
            if (result) recent = [{ q, sql, explanation }, ...recent.filter((x) => x.q !== q)].slice(0, 6);
        } catch (err) {
            if (sql) runError = err.message;
            else notice = err.message;
        } finally {
            asking = false;
        }
    }

    /** An earlier question again: its query is known, so nothing is asked. */
    function repeat(past) {
        if (asking) return;
        notice = "";
        question = answered = past.q;
        explanation = past.explanation;
        sql = modelSql = past.sql;
        rerun();
    }

    async function rerun() {
        if (!sql.trim() || asking) return;
        asking = true;
        runError = "";
        try {
            await prepare();
            result = await runSql(sql);
        } catch (err) {
            result = null;
            runError = err.message;
        } finally {
            asking = false;
        }
    }

    function localDate() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    const inputId = `${Math.random().toString(36).slice(2, 9)}-ask`;
</script>

<Card title="Ask your messages">
    {#snippet aside()}
        {#if password && questionsLeft !== null}<span class="hint num">{questionsLeft} question{questionsLeft === 1 ? "" : "s"} left today</span>{/if}
    {/snippet}

    {#if !password}
        <form class="unlock" onsubmit={unlock}>
            <p class="hint">
                Ask about your messages in plain English. Your question, and only your question, goes to OpenAI, which writes a database query; the
                query runs here, on your messages. Each question is billed to this site, so asking needs a password.
            </p>
            <label for={inputId}>Password</label>
            <div class="inline">
                <input id={inputId} type="password" autocomplete="off" bind:value={passwordInput} disabled={unlocking} />
                <Button type="submit" disabled={unlocking || !passwordInput}>{unlocking ? "Checking…" : "Unlock"}</Button>
            </div>
            {#if unlockError}<p class="error" role="alert">{unlockError}</p>{/if}
        </form>
    {:else}
        <form class="ask" onsubmit={ask}>
            <label for={inputId} class="sr">Question</label>
            <div class="inline">
                <input id={inputId} type="text" maxlength="400" placeholder="What do you want to know?" bind:value={question} disabled={asking} />
                <Button type="submit" disabled={asking || !question.trim()}>{asking ? "Asking…" : "Ask"}</Button>
            </div>
            <div class="examples">
                {#each EXAMPLES as ex (ex)}
                    <button type="button" class="chip" disabled={asking} onclick={() => { question = ex; ask(); }}>{ex}</button>
                {/each}
            </div>
            {#if recent.length > 1}
                <div class="examples">
                    <span class="hint">Asked before</span>
                    {#each recent as past (past.q)}
                        <button type="button" class="chip" disabled={asking} onclick={() => repeat(past)}>{past.q}</button>
                    {/each}
                </div>
            {/if}
            <p class="hint">
                Only your question is sent to OpenAI: if it names a number, a person or a group, that goes too.
                {#if selectedLabel}“This person” means {selectedLabel}{groupLabel ? "," : "."}{/if}
                {#if groupLabel}{selectedLabel ? "and “this group”" : "“This group”"} means {groupLabel}.{/if}
                {#if selectedLabel || groupLabel}Those come from what's picked above, and stay here.{/if}
            </p>
        </form>

        {#if asking || preparing}
            <p class="status" role="status" aria-live="polite">
                <Spinner size={16} stroke={2} />
                {#if !ready}{stage || "Getting your messages ready"}…{:else}Asking…{/if}
            </p>
        {/if}
        {#if loadError}<p class="error" role="alert">{loadError}</p>{/if}
        {#if notice}<p class="error" role="alert">{notice}</p>{/if}

        {#if explanation || result}
            <section class="answer" class:stale={asking} aria-label="Answer">
                <h3>{answered}</h3>
                <p class="explanation">{sql.trim() === modelSql.trim() ? explanation : "From your edited query."}</p>
                {#if result}<AnswerView {result} {words} {onopen} {labelOf} />{/if}
            </section>
        {/if}
        {#if runError}<p class="error" role="alert">That query didn't run: {runError}</p>{/if}

        {#if sql}
            <details class="sql" open={!!runError}>
                <summary>See or edit the query (SQL)</summary>
                <textarea bind:value={sql} rows="6" spellcheck="false" aria-label="SQL"></textarea>
                <div class="inline">
                    <Button variant="ghost" onclick={rerun} disabled={asking}>Run this SQL</Button>
                    <span class="hint">Running it again is free: it doesn't ask OpenAI.</span>
                </div>
            </details>
        {/if}

        <button type="button" class="link" onclick={lock}>Forget password</button>
    {/if}
</Card>

<style>
    .unlock, .ask { display: flex; flex-direction: column; gap: var(--space-3); }
    .inline { display: flex; gap: var(--space-2); flex-wrap: wrap; align-items: center; }
    .hint { margin: 0; font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }
    .error { margin: var(--space-3) 0 0; font-size: var(--font-xs); color: var(--tone-bad); }
    label { font-size: var(--font-xs); font-weight: var(--weight-medium); color: var(--text-2); }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    input {
        flex: 1 1 14rem;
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
    input:focus, textarea:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }

    .examples { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
    .chip {
        padding: 6px 12px;
        border: 1px solid var(--border);
        border-radius: var(--radius-pill);
        background: var(--surface-2);
        color: var(--text-2);
        font: inherit;
        font-size: var(--font-xs);
        text-align: left;
        cursor: pointer;
    }
    .chip:hover:not(:disabled) { color: var(--text-strong); border-color: var(--border-strong); }
    .chip:disabled { opacity: 0.5; cursor: progress; }

    .status { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-4) 0 0; font-size: var(--font-xs); color: var(--text-2); }
    .answer { margin-top: var(--space-5); padding-top: var(--space-5); border-top: 1px solid var(--border); }
    .answer.stale { opacity: 0.5; }
    .answer h3 { margin: 0; font-size: var(--font-lg); font-weight: var(--weight-semibold); letter-spacing: -0.01em; line-height: 1.3; color: var(--text-strong); overflow-wrap: anywhere; }
    .explanation { margin: var(--space-1) 0 var(--space-5); font-size: var(--font-sm); line-height: var(--leading); color: var(--text-2); }


    .sql { margin-top: var(--space-4); }
    .sql summary { cursor: pointer; font-size: var(--font-xs); color: var(--text-2); }
    .sql textarea {
        display: block;
        width: 100%;
        margin: var(--space-2) 0;
        padding: var(--space-2) var(--space-3);
        border: 1px solid var(--border-strong);
        border-radius: var(--radius);
        background: var(--bg);
        color: var(--text-strong);
        font-family: var(--font-mono);
        font-size: var(--font-xs);
        resize: vertical;
        box-sizing: border-box;
    }
    .link {
        margin-top: var(--space-4);
        padding: 0;
        border: 0;
        background: none;
        color: var(--text-3);
        font: inherit;
        font-size: var(--font-2xs);
        text-decoration: underline;
        cursor: pointer;
    }
    .link:hover { color: var(--text-strong); }
</style>
