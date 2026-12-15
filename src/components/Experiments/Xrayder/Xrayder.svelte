<!--
    /experiments/xrayder: hold a phone up to the webcam, screen facing away,
    and type. GPT-6.3 Astra watches the back of the phone and the hands
    around it and guesses what's being typed.

    The camera, password, clip queue and page layout are shared with lipray
    (../shared/clipReader.svelte.js, ../shared/ReaderPage.svelte). What's
    xrayder's own: each reading is a run of taps that may start with
    backspaces, applied to the transcript with applyReading, and the log
    shows each tap's candidate keys.
-->
<script>
    import ReaderPage from "../shared/ReaderPage.svelte";
    import { ClipReader } from "../shared/clipReader.svelte.js";
    import { applyReading, transcriptText } from "../shared/transcript.js";

    let segments = $state([]);

    const reader = new ClipReader({
        name: "xrayder",
        title: "xrayder",
        context: () => transcriptText(segments),
        onReading: (reading) => { segments = applyReading(segments, reading); },
        describe: (data) => ({ taps: data.taps, backspaces: data.backspaces }),
    });
</script>

<ReaderPage
    {reader}
    title="xrayder"
    subtitle="Hold your phone up to the webcam at an angle where it can't see the screen (from above, or from one side) and type. GPT-6.3 Astra watches your thumbs and the phone and works out which keys you pressed."
    description="Can GPT-6.3 Astra tell what you're typing on a phone from a webcam view of its back? An experiment."
    {segments}
    onclear={() => (segments = [])}
>
    {#snippet logDetail(clip)}
        <code>{clip.backspaces ? `⌫×${clip.backspaces} ` : ""}{clip.text ? JSON.stringify(clip.text) : "—"}</code>
        {#if clip.taps?.length}<span class="sub" title="Likely keys for each tap, in order">{clip.taps.join(" · ")}</span>{/if}
    {/snippet}

    {#snippet how()}
        <ol class="how">
            <li>Your browser records the webcam in short clips (2–4 s), back to back. Nothing is recorded until you press Start reading.</li>
            <li>Each clip goes to a Netlify function, which uploads it to OpenAI and asks GPT-6.3 Astra what was typed in it, along with the transcript so far. The clip is deleted from OpenAI as soon as the answer comes back.</li>
            <li>Astra works out the viewing angle, then finds each tap and lists the keys it could have hit from where the thumb landed, picking one. The text is built from those picks, so it can only say what the taps allow, not substitute a likely word. The transcript shades each stretch by Astra's confidence; the clip log shows every tap's candidates and pick.</li>
        </ol>
        <p class="caveat">
            This is a hard side-channel problem and the readings are often wrong. Every tap is shown with its candidate keys and every stretch of text with Astra's confidence: faded and dotted text is a guess, not a reading. It isn't live: Astra has no Realtime API and reads at high reasoning effort, so text appears several seconds after you type it.
        </p>
    {/snippet}
</ReaderPage>
