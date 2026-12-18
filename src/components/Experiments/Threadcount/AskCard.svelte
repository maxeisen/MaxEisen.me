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
-->
<script>
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import { cellText, isSingleValue } from "./lib/answer.js";

    let { dbFile, walFile = null, names = [], selectedKeys = [], selectedLabel = "" } = $props();

    const ENDPOINT = "/.netlify/functions/threadcount";
    const STORAGE_KEY = "threadcount-password";
    const EXAMPLES = [
        "My first message with 604-313-4788",
        "How many times have I said “love” to this person?",
        "Who did I text most in 2025?",
        "What hour of the day do I text the most?",
        "My longest message ever",
    ];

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
        worker.postMessage({ type: "load", db: dbFile, wal: walFile, names: $state.snapshot(names) });
        return loading;
    }

    // Names can arrive after the tables are built.
    $effect(() => {
        const pairs = $state.snapshot(names);
        if (ready) worker?.postMessage({ type: "names", names: pairs });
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
            worker.postMessage({ type: "run", id, sql: text, selected: $state.snapshot(selectedKeys) });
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

    async function writeSql(q, retry = null) {
        const res = await fetch(ENDPOINT, {
            method: "POST",
            headers: { "content-type": "application/json", "x-threadcount-password": password },
            body: JSON.stringify({ question: q, today: localDate(), hasSelected: selectedKeys.length > 0, retry }),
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
        } catch (err) {
            if (sql) runError = err.message;
            else notice = err.message;
        } finally {
            asking = false;
        }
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

    const single = $derived(result ? isSingleValue(result) : false);
    const inputId = `${Math.random().toString(36).slice(2, 9)}-ask`;
</script>

<Card title="Ask">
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
                <input id={inputId} type="text" maxlength="400" placeholder="My first message with 604-313-4788" bind:value={question} disabled={asking} />
                <Button type="submit" disabled={asking || !question.trim()}>{asking ? "Asking…" : "Ask"}</Button>
            </div>
            <div class="examples">
                {#each EXAMPLES as ex (ex)}
                    <button type="button" class="chip" disabled={asking} onclick={() => { question = ex; ask(); }}>{ex}</button>
                {/each}
            </div>
            <p class="hint">
                Only your question is sent to OpenAI: if it names a number or a person, that goes too. “This person” means
                {selectedLabel ? `whoever is picked under One person (now ${selectedLabel})` : "whoever is picked under One person"}, and stays here.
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

        {#if explanation && sql.trim() === modelSql.trim()}
            <p class="explanation">{explanation}</p>
        {:else if sql && result}
            <p class="explanation">Your edited query.</p>
        {/if}

        {#if result}
            {#if single}
                <p class="single num">{cellText(result.rows[0][0], result.columns[0])}</p>
            {:else if result.rows.length === 0}
                <p class="card-empty">No messages match.</p>
            {:else}
                <div class="table-wrap">
                    <table class="answer">
                        <thead><tr>{#each result.columns as c, i (i)}<th>{c}</th>{/each}</tr></thead>
                        <tbody>
                            {#each result.rows as row, r (r)}
                                <tr>{#each row as v, i (i)}<td class:wide={typeof v === "string" && v.length > 40}>{cellText(v, result.columns[i])}</td>{/each}</tr>
                            {/each}
                        </tbody>
                    </table>
                </div>
                <p class="hint num">{result.rows.length} row{result.rows.length === 1 ? "" : "s"}{result.truncated ? " (the first 500)" : ""} · {Math.round(result.ms)} ms</p>
            {/if}
        {/if}
        {#if runError}<p class="error" role="alert">That query didn't run: {runError}</p>{/if}

        {#if sql}
            <details class="sql" open={!!runError}>
                <summary>SQL</summary>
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

    .examples { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    .chip {
        padding: 4px 10px;
        border: 1px solid var(--border);
        border-radius: var(--radius-pill);
        background: var(--surface-2);
        color: var(--text-2);
        font: inherit;
        font-size: var(--font-2xs);
        cursor: pointer;
    }
    .chip:hover:not(:disabled) { color: var(--text-strong); border-color: var(--border-strong); }
    .chip:disabled { opacity: 0.5; cursor: progress; }

    .status { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-4) 0 0; font-size: var(--font-xs); color: var(--text-2); }
    .explanation { margin: var(--space-4) 0 var(--space-2); font-size: var(--font-sm); color: var(--text); }
    .single { margin: 0; font-size: clamp(1.6rem, 4vw, 2.25rem); font-weight: var(--weight-semibold); letter-spacing: -0.02em; color: var(--text-strong); overflow-wrap: anywhere; }

    .table-wrap { max-height: 26rem; overflow: auto; margin-bottom: var(--space-2); border-top: 1px solid var(--border); }
    .answer { width: 100%; border-collapse: collapse; font-size: var(--font-xs); }
    .answer th { position: sticky; top: 0; background: var(--surface); text-align: left; font-weight: var(--weight-medium); color: var(--text-3); padding: var(--space-2) var(--space-3) var(--space-2) 0; white-space: nowrap; }
    .answer td { padding: var(--space-2) var(--space-3) var(--space-2) 0; border-top: 1px solid var(--border); color: var(--text); vertical-align: top; white-space: nowrap; }
    .answer td.wide { white-space: normal; min-width: 16rem; }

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
