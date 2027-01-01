<script lang="ts">
	import { useStreamdown } from './context.svelte.js';
	import { splitForAnimation } from './utils/split-for-animation.js';
	let { text }: { text: string } = $props();

	const streamdown = useStreamdown();

	const tokens = $derived(splitForAnimation(text, streamdown.animation.tokenize));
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
