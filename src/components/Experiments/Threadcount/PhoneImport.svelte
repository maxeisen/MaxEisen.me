<!--
    Messages from the iPhone this is open on, through Apple's Shortcuts app
    and the site's server (lib/relay.js says why). Only for someone who chose
    it. The newest messages come first, so stopping early still gives a story.

    Props
      ondone({ db, cards })   a database to read, and names
      onback()
-->
<script>
    import { onDestroy, onMount } from "svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import * as fmt from "./lib/format.js";
    import { SHORTCUT, RelayError, runLink, savedToken, startImport, progress, batch, endImport } from "./lib/relay.js";

    let { ondone, onback } = $props();

    let days = $state("365");
    let token = $state(savedToken());
    let status = $state.raw(null); // progress(), once the phone has begun
    let error = $state("");
    let making = $state(false);
    let unsure = $state.raw(null);
    let batches = [];
    let quiet = $state(false); // nothing new for a while: the Shortcut may have stopped
    let changedAt = Date.now();
    let timer = null;
    let worker = null;
    let over = false;

    const open = (t) => (window.location.href = runLink(t));

    async function start() {
        error = "";
        try {
            token = await startImport(Number(days));
            open(token);
            check();
        } catch (err) {
            error = err instanceof RelayError ? err.message : "Couldn't reach the server. Try again.";
        }
    }

    function goOn() {
        quiet = false;
        changedAt = Date.now();
        open(token);
    }

    async function check() {
        clearTimeout(timer);
        if (over || !token || making || unsure) return;
        try {
            const next = await progress(token);
            if (next.reached !== status?.reached) {
                changedAt = Date.now();
                quiet = false;
            } else if (Date.now() - changedAt > 60_000) quiet = true;
            while (batches.length < next.batches && !over) batches.push(await batch(token, batches.length));
            if (over) return;
            status = next;
            if (next.done) return make();
        } catch (err) {
            if (err instanceof RelayError) {
                error = err.message;
                return reset();
            }
        }
        timer = setTimeout(check, 2500);
    }

    function make(me = null) {
        making = true;
        unsure = null;
        worker = new Worker(new URL("./lib/phone.worker.js", import.meta.url), { type: "module" });
        const fail = (message) => {
            error = message;
            making = false;
        };
        worker.onerror = () => fail("This browser couldn't put your messages together.");
        worker.onmessage = ({ data }) => {
            worker.terminate();
            if (data.error) return fail(data.error);
            if (data.unsure) {
                unsure = data.unsure;
                making = false;
                return;
            }
            endImport(token);
            ondone(data);
        };
        worker.postMessage({ batches, me });
    }

    function reset() {
        token = null;
        status = null;
        batches = [];
        unsure = null;
        making = false;
        quiet = false;
    }
    function cancel() {
        over = true;
        if (token) endImport(token);
        onback();
    }

    onMount(check);
    onDestroy(() => {
        over = true;
        clearTimeout(timer);
        worker?.terminate();
    });
</script>

<svelte:document onvisibilitychange={() => !document.hidden && check()} />

{#if unsure}
    <p class="body">Which one is you?</p>
    <div class="actions">{#each unsure as name (name)}<Button variant="ghost" onclick={() => make(name)}>{name}</Button>{/each}</div>
{:else if making}
    <p class="body wait" role="status"><Spinner size={18} stroke={2} /> Putting your story together…</p>
{:else if token}
    <p class="count" role="status">{fmt.int(status?.found ?? 0)} messages</p>
    <p class="body">
        {#if status?.done}Finishing…
        {:else if quiet}Your iPhone has stopped sending. Tap Continue to pick up where it left off.
        {:else if status?.started}Back to {fmt.date(status.reached)} so far. Keep your iPhone unlocked and plugged in.
        {:else}Waiting for Shortcuts. If it didn't open, add the shortcut first, then tap Continue.{/if}
    </p>
    <div class="actions">
        {#if status?.found}<Button variant={quiet ? "ghost" : "primary"} onclick={() => make()}>Use these now</Button>{/if}
        {#if !status?.done && (quiet || !status?.started)}<Button onclick={goOn}>Continue</Button>{/if}
        <Button variant="ghost" onclick={cancel}>Cancel</Button>
    </div>
{:else}
    <p class="body"><strong>This way uses our server.</strong> Your messages pass through it to this page, then it deletes them. If you leave partway, they're deleted within about an hour. To keep them off it, use a computer.</p>
    <ol class="steps">
        <li><a href={SHORTCUT} download>Add the shortcut</a>. You only do this once, and it needs iOS 26.</li>
        <li>
            <label for="tc-days">Choose how far back to go.</label>
            <select id="tc-days" bind:value={days}>
                <option value="30">Past month</option>
                <option value="365">Past year</option>
                <option value="1825">Past 5 years</option>
                <option value="0">Everything</option>
            </select>
        </li>
        <li>Tap Start, and Always Allow each time your iPhone asks. Then come back here.</li>
    </ol>
    <div class="actions">
        <Button onclick={start}>Start</Button>
        <Button variant="ghost" onclick={cancel}>Back</Button>
    </div>
{/if}
{#if !unsure && !making && !status?.done}
    <details>
        <summary>Didn't work?</summary>
        <ul>
            <li>If Shortcuts stops with an error, go to Settings → Apps → Shortcuts → Advanced and turn on Allow Sharing Large Amounts of Data. Then try again here.</li>
            <li>Long histories can take a while. The newest messages come first, so you can stop at any point and use what's here.</li>
        </ul>
    </details>
{/if}
{#if error}<p class="error" role="alert">{error}</p>{/if}

<style>
    .body { margin: 0 0 var(--space-4); max-width: 60ch; font-size: var(--font-sm); line-height: var(--leading); color: var(--text); }
    .wait { display: flex; align-items: center; gap: var(--space-2); }
    .count { margin: 0 0 var(--space-2); font-size: var(--font-xl); font-weight: 600; color: var(--text); }
    .steps { margin: 0 0 var(--space-5); padding-left: 1.3em; display: flex; flex-direction: column; gap: var(--space-3); font-size: var(--font-sm); line-height: var(--leading); color: var(--text); }
    a { color: var(--accent); }
    select { margin-left: var(--space-2); padding: var(--space-1) var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface-2); color: var(--text); font: inherit; font-size: 16px; }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    details { margin-top: var(--space-4); font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }
    summary { cursor: pointer; }
    details ul { margin: var(--space-2) 0 0; padding-left: 1.3em; display: flex; flex-direction: column; gap: var(--space-2); }
    .error { margin: var(--space-4) 0 0; font-size: var(--font-sm); color: var(--tone-bad); }
</style>
