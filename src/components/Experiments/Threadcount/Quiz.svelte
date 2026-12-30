<!--
    "Who said it?": guess who sent a message, or which year (lib/quiz.js).
    The messages are real, so it says so before showing the first.

    Shown in the site's modal window.

    Props
      first        rounds to start with: buildQuiz() or buildGroupQuiz()
      resume       { rounds, at, score, guess } to carry on from, or null
      load         () => Promise of new rounds
      nameOf       (person) => what to call them; "You" for you
      intro        whose messages these are
      onsee(id, state)   shows a message in its conversation; state is for resume
      onshare(score, rounds)
-->
<script>
    import { getContext, untrack } from "svelte";
    import Button from "../../../lib/ui/Button.svelte";
    import * as fmt from "./lib/format.js";

    let { first, resume = null, load, nameOf, intro, onsee, onshare } = $props();
    const { close } = getContext("simple-modal");

    let rounds = $state.raw(untrack(() => resume?.rounds ?? first));
    let at = $state(untrack(() => resume?.at ?? -1)); // -1: the introduction
    let score = $state(untrack(() => resume?.score ?? 0));
    let guess = $state(untrack(() => resume?.guess ?? null));

    const round = $derived(rounds[at] ?? null);
    const choices = $derived(
        !round ? [] : round.choices.map((c) => ({ value: c, label: round.kind === "who" ? nameOf(c) : String(c) })),
    );

    function pick(value) {
        if (guess !== null) return;
        guess = value;
        if (value === round.answer) score++;
    }
    function next() {
        at++;
        guess = null;
    }
    async function again() {
        rounds = await load().catch(() => rounds); // the same ones, if need be
        score = 0;
        guess = null;
        at = 0;
    }
    const verdict = $derived(score === rounds.length ? "Flawless." : score >= rounds.length * 0.7 ? "You know this thread well." : score >= rounds.length * 0.4 ? "Not bad. Not good." : "Were you even there?");
</script>

<div class="quiz">
    {#if at < 0}
        <h2 class="modal-title">Who said it?</h2>
        <p>{rounds.length} {intro}. Guess who sent each one.</p>
        <p class="hint">Picked at random, so mind who's looking.</p>
        <div class="actions"><Button onclick={next}>Start</Button><Button variant="ghost" onclick={() => close()}>Not now</Button></div>
    {:else if round}
        <p class="hint num">{at + 1} of {rounds.length} · {score} right</p>
        <h2 class="modal-title">{round.kind === "who" ? "Who said it?" : `What year did ${nameOf(round.who).replace(/^You$/, "you")} say it?`}</h2>
        <blockquote>{round.text}</blockquote>
        <div class="choices">
            {#each choices as c (c.value)}
                <button type="button" class:right={guess !== null && c.value === round.answer} class:wrong={guess === c.value && c.value !== round.answer} disabled={guess !== null} onclick={() => pick(c.value)}>{c.label}</button>
            {/each}
        </div>
        <p class="result" role="status">
            {#if guess !== null}{guess === round.answer ? "Right." : "Nope."} {nameOf(round.who)}, {fmt.date(round.ms)}.{/if}
        </p>
        {#if guess !== null}<button type="button" class="see" onclick={() => onsee(round.id, { rounds, at, score, guess })}>See in conversation</button>{/if}
        <div class="actions">
            <Button onclick={next} disabled={guess === null}>{at === rounds.length - 1 ? "See your score" : "Next"}</Button>
            <Button variant="ghost" onclick={() => close()}>Stop</Button>
        </div>
    {:else}
        <h2 class="modal-title">{verdict}</h2>
        <p class="score num">{score} out of {rounds.length}</p>
        <div class="actions">
            <Button onclick={again}>Play again</Button>
            <Button variant="ghost" onclick={() => onshare(score, rounds.length)}>Share score</Button>
            <Button variant="ghost" onclick={() => close()}>Done</Button>
        </div>
    {/if}
</div>

<style>
    .quiz { display: flex; flex-direction: column; gap: var(--space-4); }
    h2 { margin: 0; padding-right: var(--space-7, 48px); overflow-wrap: anywhere; }
    p { margin: 0; font-size: var(--font-sm); line-height: var(--leading); }
    .hint { font-size: var(--font-xs); color: var(--text-2); }
    blockquote { margin: 0; padding: var(--space-4); border-radius: 18px; background: var(--surface-2); font-size: var(--font-lg); line-height: 1.4; color: var(--text-strong); overflow-wrap: anywhere; }
    .choices { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
    .choices button { min-height: 52px; padding: var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius); background: var(--bg); color: var(--text-strong); font: inherit; font-weight: var(--weight-medium); overflow-wrap: anywhere; cursor: pointer; }
    .choices button:hover:not(:disabled) { border-color: var(--accent); }
    .choices button:disabled { cursor: default; }
    .choices .right { border-color: var(--tone-good); background: var(--tone-good-bg); }
    .choices .wrong { border-color: var(--tone-bad); background: var(--tone-bad-bg); }
    .see { align-self: flex-start; padding: 0; border: 0; background: none; color: var(--accent); font: inherit; font-size: var(--font-xs); font-weight: var(--weight-medium); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
    .result { min-height: 1.5em; }
    .score { font-size: var(--font-3xl); font-weight: var(--weight-semibold); letter-spacing: -0.03em; line-height: 1; color: var(--text-strong); }
    .actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
</style>
