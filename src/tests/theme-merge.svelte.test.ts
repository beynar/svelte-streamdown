import { describe, test, expect } from 'vitest';
import { flushSync } from 'svelte';
import { render } from 'vitest-browser-svelte';
import Streamdown from '$lib/Streamdown.svelte';
import { mergeTheme, theme } from '$lib/theme.js';

// `mergeTheme` walks the custom theme and reads every overridden value, so a
// theme whose values are getters counts its own merges: one read per pass. That
// measures the merge without mocking the module `Streamdown` imports, which is
// the only way to see the difference between merging once and merging per read.
const countingTheme = (classes = 'text-red-500') => {
	let reads = 0;
	return {
		theme: {
			link: {
				get base() {
					reads++;
					return classes;
				}
			}
		},
		get reads() {
			return reads;
		}
	};
};

const links = (n: number) =>
	Array.from({ length: n }, (_, i) => `[link ${i}](https://example.com/${i})`).join('\n\n');

describe('theme merging', () => {
	test('merges once per render, not once per theme read', () => {
		// Every element reads `streamdown.theme.<key>`, several times each, so a
		// merge per read scales with the document. A memoized merge does not.
		const few = countingTheme();
		render(Streamdown, { content: links(4), theme: few.theme });
		const fewReads = few.reads;

		const many = countingTheme();
		render(Streamdown, { content: links(40), theme: many.theme });
		const manyReads = many.reads;

		// Ten times the elements must not mean ten times the merges.
		expect(fewReads).toBeGreaterThan(0);
		expect(manyReads).toBeLessThanOrEqual(fewReads * 2);
	});

	test('a custom theme still reaches the element', () => {
		const t = countingTheme('text-red-500');
		const { container } = render(Streamdown, {
			content: '[link](https://example.com)',
			theme: t.theme
		});
		const anchor = container.querySelector('a');
		expect(anchor?.className).toContain('text-red-500');
	});

	test('a custom theme is merged over the base theme, not swapped for it', () => {
		// `mergeTheme`'s whole job: the override wins on the key it sets and the
		// base theme's other classes on that key survive.
		const { container } = render(Streamdown, {
			content: '[link](https://example.com)',
			theme: { link: { base: 'text-red-500' } }
		});
		const classes = (container.querySelector('a')?.className ?? '').split(/\s+/);
		expect(classes).toContain('text-red-500');
		// `underline` comes from the base link theme and is not in conflict.
		expect(classes).toContain('underline');
		// The base colour must have lost to the override. Compared as a whole
		// class, not a substring: `hover:text-blue-600/80` is a different utility
		// and legitimately survives.
		expect(classes).not.toContain('text-blue-600');
	});

	test('changing the theme prop re-merges', async () => {
		const { container, rerender } = render(Streamdown, {
			content: '[link](https://example.com)',
			theme: { link: { base: 'text-red-500' } }
		});
		expect(container.querySelector('a')?.className).toContain('text-red-500');

		await rerender({
			content: '[link](https://example.com)',
			theme: { link: { base: 'text-green-500' } }
		});
		const cls = container.querySelector('a')?.className ?? '';
		expect(cls).toContain('text-green-500');
		expect(cls).not.toContain('text-red-500');
	});

	test('no custom theme still renders the base theme', () => {
		const { container } = render(Streamdown, { content: '[link](https://example.com)' });
		expect(container.querySelector('a')?.className).toContain('text-blue-600');
	});

	test('mutating a reactive theme in place still re-merges', () => {
		// The risk of caching the merge: a `$state` theme mutated in place must
		// still invalidate it. The merge reads the overridden values, so those
		// reads are tracked and the cache is dropped — but only as long as the
		// merge itself stays inside the reactive computation.
		const reactiveTheme = $state({ link: { base: 'text-red-500' } });
		const { container } = render(Streamdown, {
			content: '[link](https://example.com)',
			theme: reactiveTheme
		});
		expect(container.querySelector('a')?.className).toContain('text-red-500');

		reactiveTheme.link.base = 'text-green-500';
		flushSync();

		const classes = (container.querySelector('a')?.className ?? '').split(/\s+/);
		expect(classes).toContain('text-green-500');
		expect(classes).not.toContain('text-red-500');
	});

	test('a part of a citation is merged like any other, and the other parts stay', () => {
		const merged = mergeTheme({ inlineCitation: { list: { item: 'p-4' } } });
		expect(merged.inlineCitation.list.item.split(' ')).toContain('p-4');
		expect(merged.inlineCitation.list.item.split(' ')).not.toContain('p-2');
		expect(merged.inlineCitation.list.title).toBe(theme.inlineCitation.list.title);
		expect(merged.inlineCitation.carousel).toEqual(theme.inlineCitation.carousel);
	});
});
