<script lang="ts">
	import { useStreamdown } from './context.svelte.js';
	let { text }: { text: string } = $props();

	const streamdown = useStreamdown();

	const tokenizeNewContent = (text: string) => {
		if (!text) return [];

		let splitRegex;
		if (streamdown.animation.tokenize === 'word') {
			splitRegex = /(\s+)/;
		} else {
			splitRegex = /(.)/;
		}

		return text.split(splitRegex).filter((token) => token.length > 0);
	};

	const tokens = $derived(tokenizeNewContent(text));
</script>

{#if streamdown.isMounted}
	<!-- Whitespace is rendered as a plain text node. A space in an inline-block span
	     keeps its width at a line break and is placed at the start of the next line. -->
	{#each tokens as token}
		{#if /^\s+$/.test(token)}{token}{:else}<span style={streamdown.animationTextStyle}>{token}</span
			>{/if}
	{/each}
{:else}
	{text}
{/if}
