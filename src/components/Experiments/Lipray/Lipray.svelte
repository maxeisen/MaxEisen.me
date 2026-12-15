<!--
    /experiments/lipray: speak to the webcam, facing it or turned to one side,
    and GPT-6.3 Astra reads your lips. The clips are silent: the page never
    asks for the microphone, and netlify.toml blocks it on this path.

    The camera, password, clip queue and page layout are shared with xrayder
    (../shared/clipReader.svelte.js, ../shared/ReaderPage.svelte). What's
    lipray's own: each reading is a list of words, each with its own
    confidence and the words that look the same on the lips, and every word
    becomes its own transcript segment so the shading and the alternatives
    are per word.
-->
<script>
    import ReaderPage from "../shared/ReaderPage.svelte";
    import { ClipReader } from "../shared/clipReader.svelte.js";
    import { transcriptText } from "../shared/transcript.js";
    import { wordSegments, wordLabel } from "./words.js";

    let segments = $state([]);

    const reader = new ClipReader({
        name: "lipray",
        title: "lipray",
        clipSeconds: 4,
        context: () => transcriptText(segments),
        onReading: (reading) => { segments = [...segments, ...wordSegments(transcriptText(segments), reading.words)]; },
        describe: (data) => ({ words: data.words, speaking: data.speaking }),
    });
</script>

<ReaderPage
    {reader}
    title="lipray"
    subtitle="Turn on the camera and talk, facing it or turned partly away. The clips are silent: GPT-6.3 Astra reads your lips and nothing else."
    description="Can GPT-6.3 Astra read your lips from a silent webcam clip, face on or from the side? An experiment."
    {segments}
    onclear={() => (segments = [])}
    clipLengths={[3, 4, 6]}
    watching="Watching"
>
    {#snippet logDetail(clip)}
        <code>{clip.text ? JSON.stringify(clip.text) : clip.speaking ? "—" : "(not speaking)"}</code>
        {#if clip.words?.some((w) => w.alternatives.length)}
            <span class="sub" title="Each word, with words that look the same on the lips">{clip.words.map(wordLabel).join(" · ")}</span>
        {/if}
    {/snippet}

    {#snippet how()}
        <ol class="how">
            <li>Your browser records the webcam in short clips (3–6 s), back to back, with no sound: the microphone is never switched on. Nothing is recorded until you press Start reading.</li>
            <li>Each clip goes to a Netlify function, which uploads it to OpenAI and asks GPT-6.3 Astra what was said in it, along with the transcript so far. The clip is deleted from OpenAI as soon as the answer comes back.</li>
            <li>Astra works out the angle, follows your mouth syllable by syllable, and matches the shapes it sees (lips closing, lip to teeth, rounding) to words. Many sounds look the same on the lips (p, b and m; f and v), so it gives each word a confidence and the words it could also have been. Hover a word in the transcript to see them.</li>
        </ol>
        <p class="caveat">
            Lip reading is hard even for people: much of speech happens behind the teeth, and trained lip readers catch well under half the words without sound. Faded and dotted words are guesses, and "?" marks a word Astra saw but couldn't read. Words cut by a clip boundary can go missing, so longer clips read better. It isn't live: Astra has no Realtime API, so words appear several seconds after you say them.
        </p>
    {/snippet}
</ReaderPage>
