<script lang="ts">
	// A renderer of its own, as another library would write one: no component of Streamdown in it.
	import CoreFixtureBlock from './CoreFixtureBlock.test.svelte';
	import { createStreamdown, type StreamdownProps } from '$lib/core/index.js';

	let props: StreamdownProps = $props();
	const streamdown = createStreamdown(props);
</script>

<article>
	{#each streamdown.blocks as source, index (index)}
		<CoreFixtureBlock
			{source}
			static={props.static}
			inline={props.inline}
			live={index === streamdown.blocks.length - 1}
			incomplete={streamdown.incomplete && index === streamdown.blocks.length - 1}
		/>
	{/each}
</article>
