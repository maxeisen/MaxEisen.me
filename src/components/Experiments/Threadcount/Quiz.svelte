<!--
    "Who said it?": guess who sent a message, or which year (lib/quiz.js).
    The messages are real, so it says so before showing the first.

    Props
      rounds       buildQuiz()
      name         the other person
      onagain()    asks for new rounds
      onshare(score, rounds)
    Call open() to start it.
-->
<script>
    import Button from "../../../lib/ui/Button.svelte";
    import * as fmt from "./lib/format.js";

    let { rounds, name, onagain, onshare } = $props();

    let dialog = $state(null);
    let at = $state(-1); // -1: the introduction
    let score = $state(0);
    let guess = $state(null);

    const round = $derived(rounds[at] ?? null);
    const choices = $derived(
        !round ? [] : round.kind === "who" ? [{ value: true, label: "You" }, { value: false, label: name }] : round.choices.map((y) => ({ value: y, label: String(y) })),
    );
    const answer = $derived(round?.kind === "who" ? round.mine : round?.year);

    export function open() {
        reset();
        dialog.showModal();
    }
    function reset() {
        at = -1;
        score = 0;
        guess = null;
    }
    function pick(value) {
        if (guess !== null) return;
        guess = value;
        if (value === answer) score++;
    }
    function next() {
        at++;
        guess = null;
    }
    function again() {
        onagain();
        reset();
        at = 0;
    }
    const verdict = $derived(score === rounds.length ? "Flawless." : score >= rounds.length * 0.7 ? "You know this thread well." : score >= rounds.length * 0.4 ? "You two may be merging." : "Were you even there?");
</script>

<dialog bind:this={dialog} aria-label="Who said it?">
    {#if at < 0}
        <h3>Who said it?</h3>
        <p>{rounds.length} real messages between you and {name}. Guess who sent each one.</p>
        <p class="hint">They're picked at random from your whole history, so mind who's looking at the screen.</p>
        <div class="actions"><Button onclick={next}>Start</Button><Button variant="ghost" onclick={() => dialog.close()}>Not now</Button></div>
    {:else if round}
        <p class="hint num">{at + 1} of {rounds.length} · {score} right</p>
        <h3>{round.kind === "who" ? "Who said it?" : `What year did ${round.mine ? "you" : name} say it?`}</h3>
        <blockquote>{round.text}</blockquote>
        <div class="choices">
            {#each choices as c (c.label + c.value)}
                <button type="button" class:right={guess !== null && c.value === answer} class:wrong={guess === c.value && c.value !== answer} disabled={guess !== null} onclick={() => pick(c.value)}>{c.label}</button>
            {/each}
        </div>
        <p class="result" role="status">
            {#if guess !== null}{guess === answer ? "Right." : "Nope."} {round.mine ? "You" : name}, {fmt.date(round.ms)}.{/if}
        </p>
        <div class="actions">
            <Button onclick={next} disabled={guess === null}>{at === rounds.length - 1 ? "See your score" : "Next"}</Button>
            <Button variant="ghost" onclick={() => dialog.close()}>Stop</Button>
        </div>
    {:else}
        <h3>{verdict}</h3>
        <p class="score num">{score} out of {rounds.length}</p>
        <div class="actions">
            <Button onclick={again}>Play again</Button>
            <Button variant="ghost" onclick={() => onshare(score, rounds.length)}>Share score</Button>
            <Button variant="ghost" onclick={() => dialog.close()}>Done</Button>
        </div>
    {/if}
</dialog>

<style>
    dialog { box-sizing: border-box; width: min(30rem, calc(100vw - 32px)); max-height: calc(100dvh - 32px); margin: auto; padding: var(--space-5); overflow: auto; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); color: var(--text); }
    dialog[open] { display: flex; flex-direction: column; gap: var(--space-4); }
    dialog::backdrop { background: var(--scrim); }
    h3 { margin: 0; font-size: var(--font-xl); font-weight: var(--weight-semibold); letter-spacing: -0.02em; line-height: var(--leading-tight); color: var(--text-strong); overflow-wrap: anywhere; }
    p { margin: 0; font-size: var(--font-sm); line-height: var(--leading); }
    .hint { font-size: var(--font-xs); color: var(--text-2); }
    blockquote { margin: 0; padding: var(--space-4); border-radius: 18px; background: var(--surface-2); font-size: var(--font-lg); line-height: 1.4; color: var(--text-strong); overflow-wrap: anywhere; }
    .choices { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
    .choices button { min-height: 52px; padding: var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius); background: var(--bg); color: var(--text-strong); font: inherit; font-weight: var(--weight-medium); overflow-wrap: anywhere; cursor: pointer; }
    .choices button:hover:not(:disabled) { border-color: var(--accent); }
    .choices button:disabled { cursor: default; }
    .choices .right { border-color: var(--tone-good); background: var(--tone-good-bg); }
    .choices .wrong { border-color: var(--tone-bad); background: var(--tone-bad-bg); }
    .result { min-height: 1.5em; }
    .score { font-size: var(--font-3xl); font-weight: var(--weight-semibold); letter-spacing: -0.03em; line-height: 1; color: var(--text-strong); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
</style>
