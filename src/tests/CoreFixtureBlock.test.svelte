<script lang="ts">
	import {
		citationSources,
		readBlock,
		transformUrl,
		useStreamdown,
		type StreamdownToken
	} from '$lib/core/index.js';

	let block: {
		source: string;
		static?: boolean;
		inline?: boolean;
		live?: boolean;
		incomplete?: boolean;
	} = $props();

	const streamdown = useStreamdown();
	const view = readBlock(streamdown, block);
	const tags: Record<string, string> = { paragraph: 'p', heading: 'h2', strong: 'b' };
</script>

{#snippet draw(tokens: StreamdownToken[])}
	{#each tokens as token}
		{@const children = ('tokens' in token && (token.tokens as StreamdownToken[])) || []}
		{#if token.type === 'code'}
			<pre data-incomplete={block.incomplete}>{token.text}</pre>
		{:else if token.type === 'link'}
			<a href={transformUrl(token.href, streamdown.allowedLinkPrefixes)}>{@render draw(children)}</a
			>
		{:else if token.type === 'inline-citations'}
			<cite>{citationSources(token, streamdown.sources).map(({ title }) => title)}</cite>
		{:else if children.length}
			<svelte:element this={tags[token.type] ?? 'span'}>{@render draw(children)}</svelte:element>
		{:else if 'text' in token}{token.text}{/if}
	{/each}
{/snippet}

{@render draw(view.tokens)}
