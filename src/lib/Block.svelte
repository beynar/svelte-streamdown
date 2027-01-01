<script lang="ts">
	import Element from './Elements/Element.svelte';
	import type { StreamdownToken } from './marked/index.js';
	import { readBlock } from './core/streamdown.svelte.js';
	import AnimatedText from './AnimatedText.svelte';
	import { useStreamdown } from './context.svelte.js';
	import { getContext } from 'svelte';

	let {
		block,
		static: isStatic = false,
		incomplete = false,
		live = false,
		inline = false
	}: {
		block: string;
		static?: boolean;
		/** This block ends inside an unfinished code fence (streaming only). */
		incomplete?: boolean;
		/** This is the block still being streamed into — the only one whose tail may be cut. */
		live?: boolean;
		/** One line of inline Markdown: no block is parsed, so none can wrap it. */
		inline?: boolean;
	} = $props();

	const streamdown = useStreamdown();
	const view = readBlock(streamdown, {
		get source() {
			return block;
		},
		get static() {
			return isStatic;
		},
		get inline() {
			return inline;
		},
		get live() {
			return live;
		}
	});
	const insidePopover = getContext('POPOVER');
</script>

{#snippet renderChildren(tokens: StreamdownToken[])}
	{#each tokens as token}
		{#if token}
			{@const children = (token as any)?.tokens || []}
			{@const isTextOnlyNode = children.length === 0}
			<Element {token} {incomplete} animate={view.animate}>
				{#if isTextOnlyNode}
					{#if streamdown.animation.enabled && view.animate && !insidePopover && !isStatic}
						<AnimatedText text={'text' in token ? token.text || '' : ''} />
					{:else}
						{'text' in token ? token.text : ''}
					{/if}
				{:else}
					{@render renderChildren(children)}
				{/if}
			</Element>
		{/if}
	{/each}
{/snippet}

{@render renderChildren(view.tokens)}
