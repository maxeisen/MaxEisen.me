<!--
    "Open on my phone", in the site's modal window: packs up what was read,
    encrypts and sends it, then shows the code to scan (lib/handoff.js).

    Props
      makePack()   → Promise of the packed bytes
-->
<script>
    import { onDestroy } from "svelte";
    import qrcode from "qrcode";
    import Button from "../../../lib/ui/Button.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import { send, linkFor, isWaiting, forget, HandoffError } from "./lib/handoff.js";

    let { makePack } = $props();

    let stage = $state("sending"); // sending, ready, done, failed
    let share = $state(0);
    let image = $state("");
    let error = $state("");
    let secret = null;
    let timer = null;
    const stop = new AbortController();

    async function start() {
        stage = "sending";
        share = 0;
        error = "";
        try {
            secret = await send(await makePack(), { onProgress: (s) => (share = s), signal: stop.signal });
            if (stop.signal.aborted) return forget(secret);
            image = await (qrcode.default ?? qrcode).toDataURL(linkFor(secret), { width: 480, margin: 2 });
            stage = "ready";
            timer = setTimeout(watch, 3000);
        } catch (err) {
            if (stop.signal.aborted) return;
            error = err instanceof HandoffError ? err.message : "Couldn't get your messages ready to send.";
            stage = "failed";
        }
    }
    async function watch() {
        const waiting = await isWaiting(secret).catch(() => true);
        if (stop.signal.aborted) return;
        if (waiting) timer = setTimeout(watch, 3000);
        else stage = "done";
    }

    start();
    // Closing this doesn't call it back: the phone may be partway through.
    onDestroy(() => {
        clearTimeout(timer);
        stop.abort();
    });
</script>

<h2 class="modal-title">Open on my phone</h2>
{#if stage === "sending"}
    <p class="modal-meta wait" role="status"><Spinner size={18} stroke={2} /> {share ? `Sending… ${Math.round(share * 100)}%` : "Encrypting…"}</p>
{:else if stage === "ready"}
    <p class="modal-meta">Scan this with your phone's camera.</p>
    <img src={image} alt="QR code to open threadcount on your phone" width="240" height="240" />
    <p class="note">Your messages are encrypted before they leave this computer, and only this code can unlock them. Don't share it. It works once, within an hour.</p>
{:else if stage === "done"}
    <p class="modal-meta" role="status">It's on your phone, and gone from our server.</p>
{:else}
    <p class="modal-meta" role="alert">{error}</p>
    <Button onclick={start}>Try again</Button>
{/if}

<style>
    .wait { display: flex; align-items: center; gap: var(--space-2); }
    img { display: block; margin: var(--space-4) auto; border-radius: var(--radius-sm); }
    .note { margin: 0; font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }
</style>
