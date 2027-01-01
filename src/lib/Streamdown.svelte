<script lang="ts" generics="Source extends Record<string, any> = Record<string, any>">
	import Block from './Block.svelte';
	import type { StreamdownContext, StreamdownProps } from './context.svelte.js';
	import { createStreamdown } from './core/streamdown.svelte.js';
	import { mergeTheme, shadcnTheme, type Theme } from './theme.js';
	import { useDarkMode } from '$lib/utils/darkMode.svelte.js';
	import { resolveHighlightTheme } from '$lib/utils/highlightThemes.js';

	let {
		class: className,
		theme,
		baseTheme,
		mergeTheme: shouldMergeTheme = true,
		highlightTheme,
		streamdown = $bindable(),
		element = $bindable(),
		...options
	}: StreamdownProps<Source> = $props();

	const darkMode = useDarkMode();

	const resolvedHighlightTheme = $derived(
		resolveHighlightTheme(highlightTheme, options.highlightThemes, darkMode.current)
	);

	// Computed once per theme change, not once per read. Every element reads
	// `streamdown.theme.<key>` — several times each, ~97 sites in all — and
	// `mergeTheme` walks and reallocates the whole theme on every call, so a
	// plain getter re-merged it linearly in the size of the document (two full
	// merges per element). This also makes the object referentially stable,
	// which a getter returning a fresh `{...base}` never was.
	const resolvedTheme = $derived(
		shouldMergeTheme
			? mergeTheme(theme, baseTheme)
			: theme || (baseTheme === 'shadcn' ? shadcnTheme : theme)
	);

	// The context lives here, not in the `streamdown` prop: a parent that spreads its props re-applies
	// all of them on any change, `streamdown: undefined` included, and that would take it away.
	const context = createStreamdown<Source>(options as StreamdownProps<Source>, {
		get theme() {
			return resolvedTheme as Theme;
		},
		get highlightTheme() {
			return resolvedHighlightTheme;
		},
		get element() {
			return element;
		}
	});

	// Handed out to `bind:streamdown`; nothing here reads it back.
	streamdown = context as StreamdownContext<any>;
</script>

{#snippet blocks()}{#each context.blocks as block, index (index)}<Block
			static={options.static}
			inline={options.inline}
			{block}
			live={index === context.blocks.length - 1}
			incomplete={context.incomplete && index === context.blocks.length - 1}
		/>{/each}{/snippet}

{#if options.inline}
	<span bind:this={element} class={className}>{@render blocks()}</span>
{:else}
	<div bind:this={element} class={className}>{@render blocks()}</div>
{/if}

<style global>
	:global {
		/* Line numbers: a counter on the line span that already exists (why it is
		   here and not in the theme: see resolveLineNumbers). CSS ships as a string
		   at runtime, so keep this short. */
		[data-streamdown-code] pre[data-line-numbers] > code > span {
			counter-increment: sd-line;
		}

		[data-streamdown-code] pre[data-line-numbers] > code > span::before {
			content: counter(sd-line);
		}

		/* Lives here, not in Mermaid.svelte: the table overlay needs it on pages
		   that never render a diagram. Global, so it only matches elements Streamdown
		   marks as expandable: `data-expanded` is a common attribute name on the
		   host page. `:where` keeps the specificity of a bare attribute selector. */
		:where([data-streamdown-expandable])[data-expanded='true'] {
			position: fixed;
			top: 16px;
			left: 16px;
			width: calc(100vw - 32px);
			height: calc(100vh - 32px);
			z-index: 2147483647;
			margin: 0px;
		}

		@keyframes sd-fade {
			from {
				opacity: 0;
			}
			to {
				opacity: 1;
			}
		}

		@keyframes sd-blur {
			from {
				opacity: 0;
				filter: blur(5px);
			}
			to {
				opacity: 1;
				filter: blur(0px);
			}
		}

		@keyframes sd-slideUp {
			from {
				transform: translateY(10%);
				opacity: 0;
			}
			to {
				transform: translateY(0);
				opacity: 1;
			}
		}

		@keyframes sd-slideDown {
			from {
				transform: translateY(-10%);
				opacity: 0;
			}
			to {
				transform: translateY(0);
				opacity: 1;
			}
		}
	}
</style>
