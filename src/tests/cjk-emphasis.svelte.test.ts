import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';
import markedCjkFriendly from 'marked-cjk-friendly';
import Streamdown from '$lib/Streamdown.svelte';

const emphasisTokenizer = markedCjkFriendly().tokenizer?.emStrong;
const closing = '以**弥鹿（Mideer）**为代表';
const opening = '而是寻找**“价值观一致、能力互补且能在逆境中互相推一把的人”**。';
const boldText = (container: HTMLElement) =>
	Array.from(container.querySelectorAll('strong'), (element) => element.textContent);

describe('CJK emphasis tokenizer', () => {
	test('preserves the default behavior on other instances', () => {
		const content = closing + '\n\n' + opening;
		const custom = render(Streamdown, { content, static: true, emphasisTokenizer });
		const defaults = render(Streamdown, { content, static: true });

		expect(boldText(custom.container)).toEqual([
			'弥鹿（Mideer）',
			'“价值观一致、能力互补且能在逆境中互相推一把的人”'
		]);
		expect(boldText(defaults.container)).toEqual([]);
		expect(defaults.container.textContent).toContain(opening);
	});

	test('renders the same emphasis when a streaming block is appended', async () => {
		const { container, rerender } = render(Streamdown, { content: closing, emphasisTokenizer });
		await rerender({ content: closing + '\n\n- ' + opening });

		expect(boldText(container)).toEqual([
			'弥鹿（Mideer）',
			'“价值观一致、能力互补且能在逆境中互相推一把的人”'
		]);
	});

	test('supports inline emphasis and falls back to Marked for ordinary Markdown', () => {
		const content = '以*弥鹿（Mideer）*为代表，另有 **ordinary bold**。';
		const { container } = render(Streamdown, { content, inline: true, emphasisTokenizer });

		expect(container.querySelector('em')?.textContent).toBe('弥鹿（Mideer）');
		expect(boldText(container)).toEqual(['ordinary bold']);
	});
});
