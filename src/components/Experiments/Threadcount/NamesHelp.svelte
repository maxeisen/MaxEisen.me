<!--
    How to put names to the numbers, in the site's modal window.
    Props: onfolder() opens the folder picker, onfile() the file picker.
-->
<script>
    import Button from "../../../lib/ui/Button.svelte";
    import { MAC_CONTACTS } from "./lib/device.js";
    let { onfolder, onfile } = $props();

    async function copyAndChoose() {
        await navigator.clipboard.writeText(MAC_CONTACTS).catch(() => {}); // it's below, to copy by hand
        onfolder();
    }
</script>

<h2 class="modal-title">Add names</h2>
<p class="modal-meta">Messages only stores numbers and emails. Your contacts stay in this tab too.</p>
<ol class="modal-description">
    <li>Click the button. It copies where your Mac keeps contacts and opens the folder picker.</li>
    <li>Press ⇧⌘G, paste, and press Return.</li>
    <li>Choose that folder. If your browser asks about uploading, say yes: nothing leaves this tab.</li>
</ol>
<div class="actions"><Button onclick={copyAndChoose}>Copy location and choose folder</Button></div>
<details>
    <summary>Other ways</summary>
    <ul>
        <li>The folder is <code>{MAC_CONTACTS}</code></li>
        <li>iPhone backup: drop its folder on this page.</li>
        <li>
            Exported contacts: in Contacts, press ⌘A, choose File → Export → Export vCard…, then
            <button type="button" onclick={onfile}>choose the file</button>.
        </li>
    </ul>
</details>

<style>
    ol { padding-left: 1.3em; }
    li { margin-bottom: var(--space-2); }
    .actions { margin-top: var(--space-5); }
    details { margin-top: var(--space-4); font-size: var(--font-xs); line-height: var(--leading); color: var(--text-2); }
    summary { cursor: pointer; }
    ul { margin: var(--space-2) 0 0; padding-left: 1.3em; }
    code { font-family: var(--font-mono); overflow-wrap: anywhere; }
    button { padding: 0; border: 0; background: none; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
</style>
