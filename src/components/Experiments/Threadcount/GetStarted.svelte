<!--
    Before a file is open: how to get one, for the device this is on.

    A page can't open the file picker in ~/Library: browsers only offer
    Desktop, Documents, Downloads and the like as starting points. So the
    button puts the path on the clipboard first, ready for the picker's own
    Go to Folder. A phone won't give a page its messages, so there it offers to
    send the link to a computer or, on an iPhone, to bring them in through
    Shortcuts and the site's server (PhoneImport).

    Props
      busy, stage, error, notice   how reading is going
      onchoose()   opens the file picker
      ondemo()     shows the sample
      onphone({ db, cards })   messages from an iPhone
-->
<script>
    import Card from "../../../lib/ui/Card.svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import Spinner from "../../../lib/ui/Spinner.svelte";
    import Tabs from "../../../lib/ui/Tabs.svelte";
    import PhoneImport from "./PhoneImport.svelte";
    import { savedToken } from "./lib/relay.js";
    import { deviceOf, hasShortcuts, MAC_PATH, BACKUP_FILE, MAC_BACKUPS, WINDOWS_BACKUPS } from "./lib/device.js";

    let { busy, stage, error, notice, onchoose, ondemo, onphone } = $props();

    const device = deviceOf(navigator);
    let source = $state(device === "mac" ? "mac" : "backup");
    let importing = $state(hasShortcuts(navigator) && !!savedToken()); // one was under way
    let copied = $state("");
    let shareNote = $state("");

    async function copy(text) {
        try {
            await navigator.clipboard.writeText(text);
            copied = text;
        } catch {
            copied = ""; // it's on the page to copy by hand
        }
    }
    async function copyAndChoose(text) {
        await copy(text);
        onchoose();
    }

    async function sendLink() {
        const url = `${window.location.origin}/experiments/threadcount`;
        try {
            if (navigator.share) await navigator.share({ title: "threadcount", url });
            else {
                await navigator.clipboard.writeText(url);
                shareNote = "Link copied.";
            }
        } catch (err) {
            if (err?.name !== "AbortError") shareNote = `Open ${url} on your computer.`;
        }
    }
</script>

{#snippet path(text)}
    <button type="button" class="path" onclick={() => copy(text)} aria-label="Copy {text}"><code>{text}</code><span>{copied === text ? "Copied" : "Copy"}</span></button>
{/snippet}

<Card title={importing ? "Import from this iPhone" : device === "phone" && !hasShortcuts(navigator) ? "Open this on your computer" : "Open your messages"}>
    {#if busy}
        <div class="busy" role="status" aria-live="polite"><Spinner size={28} stroke={2} /><p>{stage}…</p></div>
    {:else if importing}
        <PhoneImport ondone={onphone} onback={() => (importing = false)} />
    {:else if device === "phone"}
        <p class="body">On a computer, your messages never leave it: use a Mac that gets your texts, or an iPhone backup.{#if hasShortcuts(navigator)}{" "}Or import them right here, through our server.{/if}</p>
        <div class="actions">
            <Button onclick={sendLink}>Send myself the link</Button>
            {#if hasShortcuts(navigator)}<Button variant="ghost" onclick={() => (importing = true)}>Import from this iPhone</Button>{/if}
            <Button variant="ghost" onclick={ondemo}>Try it with sample data</Button>
        </div>
        {#if shareNote}<p class="hint" role="status">{shareNote}</p>{/if}
    {:else}
        <div class="sources"><Tabs bind:active={source} id="tc-source" label="Where your messages are" tabs={[{ key: "mac", label: "This Mac" }, { key: "backup", label: "iPhone backup" }]} /></div>

        <div role="tabpanel" id="tc-source-panel-mac" aria-labelledby="tc-source-tab-mac" hidden={source !== "mac"}>
            <ol class="steps">
                <li>Click the button. It copies the file's location and opens the file picker.</li>
                <li>Press <kbd>⇧⌘G</kbd>, paste, and press Return.</li>
                <li>Hold <kbd>⌘</kbd> and click <code>chat.db-wal</code> too (your newest messages), then Open.</li>
            </ol>
            <div class="actions">
                <Button onclick={() => copyAndChoose(MAC_PATH)}>Copy location and choose files</Button>
                <Button variant="ghost" onclick={ondemo}>Try it with sample data</Button>
            </div>
            <details>
                <summary>Didn't work?</summary>
                <ul>
                    <li>The location is {@render path(MAC_PATH)}</li>
                    <li>If the browser can't read the files, open that folder in Finder, copy both to your Desktop, and drop the copies here.</li>
                    <li>If messages are missing, turn on Messages in iCloud (Messages → Settings → iMessage) and let it sync.</li>
                </ul>
            </details>
        </div>

        <div role="tabpanel" id="tc-source-panel-backup" aria-labelledby="tc-source-tab-backup" hidden={source !== "backup"}>
            <ol class="steps">
                <li>Plug in your iPhone and back it up to this computer with Finder, iTunes or Apple Devices. Leave “Encrypt local backup” off.</li>
                <li>Open the backup's folder. On a Mac: Finder → your iPhone → Manage Backups, then right-click the backup and choose Show in Finder.</li>
                <li>Drag that folder onto this page. Your contacts' names come with it.</li>
            </ol>
            <div class="actions">
                <Button variant="ghost" onclick={ondemo}>Try it with sample data</Button>
            </div>
            <details>
                <summary>Didn't work?</summary>
                <ul>
                    <li>Backups on a Mac are in {@render path(MAC_BACKUPS)}</li>
                    {#each WINDOWS_BACKUPS as folder (folder)}<li>On Windows, in {@render path(folder)}</li>{/each}
                    <li>To choose the file instead, <button type="button" class="inline" onclick={() => copyAndChoose(BACKUP_FILE)}>copy its name and open the picker</button>, then search the backup for it. It won't bring names.</li>
                </ul>
            </details>
        </div>
        <p class="hint">You can drop files or a whole folder anywhere on this page.</p>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if notice}<p class="hint" role="status">{notice}</p>{/if}
</Card>

<style>
    .sources { margin-bottom: var(--space-5); }
    .body { margin: 0 0 var(--space-4); max-width: 60ch; font-size: var(--font-sm); line-height: var(--leading); color: var(--text); }
    .steps { margin: 0 0 var(--space-5); padding-left: 1.3em; display: flex; flex-direction: column; gap: var(--space-3); font-size: var(--font-sm); line-height: var(--leading); color: var(--text); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
    code, kbd { font-family: var(--font-mono); font-size: 0.92em; overflow-wrap: anywhere; }
    kbd { padding: 0 4px; border: 1px solid var(--border-strong); border-radius: 4px; background: var(--surface-2); }
    details { margin-top: var(--space-4); font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }
    summary { cursor: pointer; }
    details ul { margin: var(--space-2) 0 0; padding-left: 1.3em; display: flex; flex-direction: column; gap: var(--space-2); }
    .path { display: inline-flex; gap: var(--space-2); max-width: 100%; padding: 2px var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-2); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
    .path span { color: var(--accent); }
    .inline { padding: 0; border: 0; background: none; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
    .hint { margin: var(--space-4) 0 0; font-size: var(--font-xs); color: var(--text-2); }
    .error { margin: var(--space-4) 0 0; font-size: var(--font-sm); color: var(--tone-bad); }
    .busy { min-height: 12rem; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-3); font-size: var(--font-sm); color: var(--text-2); }
    .busy p { margin: 0; }
</style>
