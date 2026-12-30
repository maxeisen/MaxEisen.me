<!--
    How to put names to the numbers, in the site's modal window.
    Props: onchoose() opens the file picker.
-->
<script>
    import Button from "../../../lib/ui/Button.svelte";
    let { onchoose } = $props();
</script>

<h2 class="modal-title">Add names</h2>
<p class="modal-meta">Messages only stores numbers and emails. Your contacts stay in this tab too.</p>
<ol class="modal-description">
    <li>In Contacts on your Mac, click a contact and press ⌘A.</li>
    <li>Choose File → Export → Export vCard…</li>
    <li>Choose the exported file here, or drop it on the page.</li>
</ol>
<div class="actions"><Button onclick={onchoose}>Choose contacts file</Button></div>

<style>
    ol { padding-left: 1.3em; }
    li { margin-bottom: var(--space-2); }
    .actions { margin-top: var(--space-5); }
</style>
