<!--
    Shared circular close button (the "x" used by modal windows + drawers).
    Absolutely positioned; pass top/right to place it within the parent.
    Forwards onclick and any other attributes.
-->
<script>
	let { onclick, top = '0.5rem', right = '0.5rem', label = 'Close', ...rest } = $props();
</script>

<button
	class="close-btn"
	type="button"
	{onclick}
	aria-label={label}
	style="top: {top}; right: {right};"
	{...rest}
>
	<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
</button>

<style>
	/* Big enough to hit without aiming: 40px, or 44px (Apple's minimum touch
	   target) on touch screens. A filled circle with a border so it still
	   reads as a button when it sits over a photo at the top of a modal. */
	.close-btn {
		position: absolute;
		z-index: var(--z-raised);
		display: flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: var(--radius-pill);
		background: var(--surface-2);
		color: var(--text-strong);
		cursor: pointer;
		transition: background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease);
	}
	.close-btn:hover { background: var(--border); }
	.close-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
	svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }

	@media (pointer: coarse) {
		.close-btn { width: 44px; height: 44px; }
	}
</style>
