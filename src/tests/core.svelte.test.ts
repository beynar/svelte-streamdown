import { describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { tick } from 'svelte';
import CoreFixture from './CoreFixture.test.svelte';

const html = (container: Element) =>
	container.querySelector('article')!.innerHTML.replace(/<!--.*?-->|\s(?=\s|<|$)/g, '');

describe('a renderer written on svelte-streamdown/core', () => {
	test('draws the document with its own elements', () => {
		const { container } = render(CoreFixture, {
			content: '# Title\n\nSome **bold** text and a [link](https://example.com/a).'
		});
		expect(html(container)).toContain('<h2>Title</h2>');
		expect(html(container)).toContain('<b>bold</b>');
		expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com/a');
		expect(container.querySelector('[class], [data-streamdown-paragraph]')).toBeNull();
	});

	test('closes what is being written, and keeps the blocks before it', async () => {
		const screen = render(CoreFixture, { content: 'First.\n\nSecond **bo' });
		const first = screen.container.querySelector('p')!;
		expect(screen.container.querySelector('b')?.textContent).toBe('bo');

		await screen.rerender({ content: 'First.\n\nSecond **bold**.\n\n```ts\nlet a' });
		await tick();
		expect(screen.container.querySelector('p')).toBe(first);
		expect(screen.container.querySelector('b')?.textContent).toBe('bold');
		expect(screen.container.querySelector('pre')?.dataset.incomplete).toBe('true');

		await screen.rerender({ content: 'First.\n\nSecond **bold**.\n\n```ts\nlet a\n```\n' });
		await tick();
		expect(screen.container.querySelector('pre')?.dataset.incomplete).toBe('false');
	});

	test('`static` leaves an open mark as written, `inline` reads no block', () => {
		const fixed = render(CoreFixture, { content: 'Second **bo', static: true });
		expect(fixed.container.textContent?.trim()).toBe('Second **bo');
		const line = render(CoreFixture, { content: '# Not a **title**', inline: true });
		expect(line.container.querySelector('h2, p')).toBeNull();
		expect(line.container.querySelector('b')?.textContent).toBe('title');
	});

	test('applies the rules on addresses and sources', () => {
		const { container } = render(CoreFixture, {
			content: '[no](https://evil.example) and [a]',
			allowedLinkPrefixes: ['https://good.example'],
			sources: { a: { title: 'Report', url: 'javascript:alert(1)' } }
		});
		expect(container.querySelector('a')?.hasAttribute('href')).toBe(false);
		expect(container.querySelector('cite')?.textContent).toBe('Report');
	});
});
