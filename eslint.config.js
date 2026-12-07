/**
 * Lint rules describing how this repo is actually written, rather than a
 * generic preset it doesn't follow.
 *
 * It exists mostly so the rules are visible while writing rather than after
 * pushing: the static analysis on pull requests runs its own default ESLint
 * config, which disagrees with the house style in ways that produce noise
 * (braces around one-line guards, a complexity ceiling of 4, snake_case from
 * Strava and Cloudinary payloads read as naming errors). Where a rule here
 * differs from that default, the comment says why.
 *
 * ESLint 10 flat config. The analyser still runs ESLint 8, so a rule that is
 * new in 9 or 10 can show up here without showing up there.
 */
import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import globals from "globals";

export default [
	{
		ignores: [
			"dist/",
			"public/build/",
			"public/styles/",
			"private/",
			"test-results/",
		],
	},
	js.configs.recommended,
	{
		languageOptions: {
			ecmaVersion: 2023,
			sourceType: "module",
			globals: {
				...globals.browser,
				// Svelte runes are compiler intrinsics, not imports.
				$state: "readonly",
				$derived: "readonly",
				$effect: "readonly",
				$props: "readonly",
				$bindable: "readonly",
				$inspect: "readonly",
				$host: "readonly",
				// Injected by the Netlify Functions runtime (see _shared/env.js).
				Netlify: "readonly",
			},
		},
		rules: {
			// The house style is a one-line guard — `if (!dayKey) return "";` —
			// which reads better than three lines of the same thing. Braces are
			// still required the moment the body moves onto its own line.
			curly: ["error", "multi-line"],
			eqeqeq: ["error", "smart"],
			// Payload fields arrive snake_case from Strava and Cloudinary; renaming
			// them at the boundary would obscure what the API actually returned.
			camelcase: ["error", { properties: "never", ignoreDestructuring: true }],
			// console.log IS the output in scripts/ (overridden below); everywhere
			// else it's a leftover, while warn/error are deliberate.
			"no-console": ["error", { allow: ["warn", "error"] }],
			"no-unused-vars": [
				"error",
				// Rest siblings are how fields get dropped from a payload:
				// `const { display_name, ...rest } = photo`.
				{ args: "after-used", caughtErrors: "none", ignoreRestSiblings: true },
			],
			"no-use-before-define": ["error", { functions: false, classes: false }],
			// Storage and parse failures are routinely "the same as absent", and an
			// empty catch says that more clearly than a comment would.
			"no-empty": ["error", { allowEmptyCatch: true }],
			// A file may also declare a rune for another analyser's benefit; that
			// isn't a redeclaration of the globals above.
			"no-redeclare": ["error", { builtinGlobals: false }],
			// Tabs indent, spaces align: continuation lines inside block comments
			// line up under the text above them regardless of tab width.
			"no-mixed-spaces-and-tabs": ["error", "smart-tabs"],
			// A warning, not a gate: a handful of older functions are over this and
			// splitting them up is its own piece of work.
			complexity: ["warn", 12],
			"prefer-const": "error",
			"no-var": "error",
		},
	},
	...svelte.configs.recommended,
	{
		files: ["**/*.svelte"],
		rules: {
			// `let { title } = $props()` is required syntax, not a missed const.
			"prefer-const": "off",
			// Compiler warnings — a11y, unused CSS. `vite build` already
			// prints these, so surface them without gating on them.
			"svelte/valid-compile": "warn",
			// The site renders its own markdown through marked.
			"svelte/no-at-html-tags": "off",
			// New in the plugin's 3.x recommended set. Most `{#each}` blocks here
			// walk fixed content lists that never reorder, and Svelte 5 throws on
			// a duplicate key, so a key is added where a list actually changes.
			"svelte/require-each-key": "off",
			// Also new in 3.x. The Map/Set/Date instances it flags are working
			// values (a prefetch cache, date maths in the clock) that nothing
			// reads reactively; the Svelte versions would only add tracking.
			"svelte/prefer-svelte-reactivity": "off",
			// Runes are conventionally declared below the handlers that read
			// them, which is safe: handlers only run after init.
			"no-use-before-define": [
				"error",
				{ functions: false, classes: false, variables: false },
			],
		},
	},
	{
		files: [
			"netlify/**/*.js",
			"scripts/**/*.{js,mjs}",
			"e2e/**/*.js",
			"**/*.config.js",
			"**/*.test.js",
		],
		languageOptions: { globals: { ...globals.node } },
	},
	{
		files: ["scripts/**/*.{js,mjs}"],
		rules: { "no-console": "off" },
	},
];
