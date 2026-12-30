<!--
    What was sent in a message besides words. With the folder it came from
    (lib/folder.svelte.js), photos and videos are shown, each opened only
    once it's near the screen; without, or on a phone, a label says what
    it was. Every tile is one size, so a photo arriving never moves the
    conversation.

    Props
      files   lib/attachments.js's attachments
-->
<script>
    import { labelFor, isPicture, canShow, openAttachment } from "./lib/attachments.js";
    import { isSafari } from "./lib/device.js";
    import { folder } from "./lib/folder.svelte.js";

    let { files } = $props();

    let urls = $state({}); // index → an address for the file; null if it can't be shown
    let why = $state({}); // index → why not
    let viewing = $state(null);
    let viewer = $state(null);

    /** The file, or null having said why not. */
    async function fetchFile(i) {
        const { blob = null, blocked } = await openAttachment(folder.open, files[i]);
        if (blocked) folder.blocked = true;
        if (!blob) why[i] = blocked ? "Your browser wasn't allowed to read it" : "Not in this folder";
        return blob;
    }

    /** Opens the file once its tile comes near the screen, and lets go of it when it leaves the page. */
    function near(node, i) {
        let url = null;
        let gone = false;
        const watch = new IntersectionObserver(
            async ([entry]) => {
                if (!entry.isIntersecting) return;
                watch.disconnect();
                const blob = await fetchFile(i);
                if (gone) return;
                if (blob) url = URL.createObjectURL(blob);
                urls[i] = url;
            },
            { rootMargin: "600px", scrollMargin: "600px" }, // the second is for inside a conversation, which scrolls itself
        );
        watch.observe(node);
        return {
            destroy() {
                gone = true;
                watch.disconnect();
                if (url) URL.revokeObjectURL(url);
            },
        };
    }
    function cantShow(i) {
        const apples = /hei[cf]|\.caf$|x-caf/i.test(`${files[i].type} ${files[i].name}`); // formats Chrome doesn't open
        why[i] = apples && !isSafari(navigator) ? "Open threadcount in Safari for this one" : "This browser can't open it";
        urls[i] = null;
    }

    function view(i) {
        viewing = i;
        viewer.showModal();
    }
    // Escape closes only this, not the conversation or story underneath.
    const onKey = (e) => e.stopPropagation();

    async function save(file, i) {
        const blob = await fetchFile(i);
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name || "file";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
</script>

<div class="files">
    {#each files as f, i (i)}
        {#if folder.open && canShow(f)}
            {#if f.kind === "voice" || f.kind === "audio"}
                <div class="sound" use:near={i}>
                    {#if urls[i]}<audio controls src={urls[i]} aria-label={labelFor(f)} onerror={() => cantShow(i)}></audio>
                    {:else}<span class="label">{labelFor(f)}{why[i] ? `. ${why[i]}` : ""}</span>{/if}
                </div>
            {:else}
                <div class="tile" class:sticker={f.kind === "sticker"} use:near={i}>
                    {#if urls[i]}
                        <button type="button" onclick={() => view(i)} aria-label="Open {labelFor(f).toLowerCase()}">
                            {#if isPicture(f)}<img src={urls[i]} alt="" onerror={() => cantShow(i)} />
                            {:else}
                                <!-- svelte-ignore a11y_media_has_caption -->
                                <video src="{urls[i]}#t=0.1" preload="metadata" muted playsinline onerror={() => cantShow(i)}></video>
                                <span class="play" aria-hidden="true">▶</span>
                            {/if}
                        </button>
                    {:else}
                        <p>{labelFor(f)}{#if why[i]}<small>{why[i]}</small>{/if}</p>
                    {/if}
                </div>
            {/if}
        {:else if folder.open}
            <button type="button" class="label save" onclick={() => save(f, i)} aria-label="Save {labelFor(f)}">{labelFor(f)}{why[i] ? `. ${why[i]}` : " ↓"}</button>
        {:else}
            <span class="label">{labelFor(f)}</span>
        {/if}
    {/each}
</div>

<!-- A click anywhere but on the video's controls closes it. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog bind:this={viewer} aria-label={viewing === null ? "Photo" : labelFor(files[viewing])} onkeydown={onKey} onclose={() => (viewing = null)} onclick={(e) => { e.stopPropagation(); if (e.target.tagName !== "VIDEO") viewer.close(); }}>
    {#if viewing !== null && urls[viewing]}
        {#if isPicture(files[viewing])}<img src={urls[viewing]} alt={labelFor(files[viewing])} />
        {:else}
            <!-- svelte-ignore a11y_media_has_caption -->
            <video src={urls[viewing]} controls autoplay playsinline></video>
        {/if}
        <button type="button" aria-label="Close {labelFor(files[viewing]).toLowerCase()}">✕</button>
    {/if}
</dialog>

<style>
    .files { display: flex; flex-wrap: wrap; gap: 4px; max-width: 100%; justify-content: inherit; }
    .label { display: inline-block; max-width: 100%; box-sizing: border-box; padding: 8px 13px; border: 1px solid var(--border-strong); border-radius: 18px; background: none; color: inherit; font: inherit; font-size: var(--font-sm); line-height: 1.38; text-align: left; overflow-wrap: anywhere; }
    .save { cursor: pointer; }
    .sound { height: 44px; display: flex; align-items: center; max-width: 100%; }
    audio { width: 17rem; max-width: 100%; height: 40px; }

    .tile { width: 210px; height: 210px; max-width: 100%; box-sizing: border-box; overflow: hidden; border-radius: 18px; background: var(--surface-2); color: var(--text-2); }
    .tile.sticker { width: 120px; height: 120px; background: none; }
    .tile button { position: relative; display: block; width: 100%; height: 100%; padding: 0; border: 0; background: none; cursor: zoom-in; }
    .tile button:focus-visible { outline: 3px solid var(--accent); outline-offset: -3px; border-radius: 18px; }
    .tile img, .tile video { display: block; width: 100%; height: 100%; object-fit: cover; }
    .tile.sticker img { object-fit: contain; }
    .tile p { height: 100%; margin: 0; padding: var(--space-3); box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: var(--font-sm); color: inherit; text-align: center; }
    small { font-size: var(--font-2xs); }
    .play { position: absolute; inset: 0; margin: auto; width: 48px; height: 48px; display: grid; place-items: center; border-radius: 50%; background: rgba(0, 0, 0, 0.55); color: #fff; font-size: 18px; }

    dialog { width: 100vw; height: 100dvh; max-width: none; max-height: none; box-sizing: border-box; margin: 0; padding: 0; border: 0; background: rgba(0, 0, 0, 0.92); cursor: zoom-out; }
    dialog[open] { display: grid; place-items: center; }
    dialog img, dialog video { max-width: 100vw; max-height: 100dvh; object-fit: contain; }
    dialog > button { position: fixed; top: max(12px, env(safe-area-inset-top)); right: 12px; width: 44px; height: 44px; border: 0; border-radius: 50%; background: rgba(255, 255, 255, 0.16); color: #fff; font-size: 18px; cursor: pointer; }
</style>
