import { beforeAll, describe, expect, test } from 'vitest';
import { measureSizes, type EntryName, type Sizes } from '../../scripts/measure-size.js';

// Budgets in bytes. `code` and `parser` were set in 4.1.0 at ~5% above what was
// measured then and are deliberately NOT re-baselined; `root` was raised on
// purpose in 5.0.0, when clsx + tailwind-merge were replaced by `cn` (see the
// changelog). Measured on that swap (`pnpm test:size`):
//   root   202_386 min / 65_188 gzip   (was 200_097 / 61_784 on clsx + tw-merge)
//   code    44_586 min / 15_977 gzip
//   parser  77_072 min / 24_439 gzip
// `cn` costs ~2.3 KB min / ~3.4 KB gzip more than the two packages it replaces:
// its compiled lookup tables are high-entropy, so they gzip worse than
// tailwind-merge's repetitive config. That is the trade accepted for a ~25x
// faster merge on the one call shape this library makes (see `mergeTheme`).
// `parser` gzip was raised on purpose in 5.1.0, from 24_900 to 25_400: telling the streaming
// completer which marks belong to an address, and the `inline` lexer, took it from 24_718 to 25_082.
// Raised again in 5.1.2, to 80_700 and 26_000: telling a price from a formula with one rule for the
// lexer and the completer took it from 78_839 and 25_139 to 79_703 and 25_663.
// Dependencies are bundled in (only `svelte` is external), so a dependency bump
// moves these too — that is the point, it is what a consumer downloads.
const budgets: Record<EntryName, { min: number; gzip: number }> = {
	root: { min: 212_600, gzip: 68_500 },
	core: { min: 94_900, gzip: 31_000 },
	code: { min: 45_400, gzip: 16_400 },
	parser: { min: 80_700, gzip: 26_000 }
};

let sizes: Sizes;

beforeAll(async () => {
	sizes = await measureSizes();
	console.log(
		'bundle sizes',
		JSON.stringify(sizes, (key, value) => (key === 'files' ? undefined : value))
	);
}, 120_000);

describe('bundle size', () => {
	for (const name of Object.keys(budgets) as EntryName[]) {
		test(name, () => {
			for (const kind of ['min', 'gzip'] as const) {
				const actual = sizes[name][kind];
				expect(
					actual,
					`${name} ${kind} grew to ${actual} B (budget ${budgets[name][kind]} B). If that is intended, set the budget to ${Math.ceil((actual * 1.05) / 100) * 100}.`
				).toBeLessThanOrEqual(budgets[name][kind]);
			}
		});
	}

	// Who draws every element with their own components must not pay for ours.
	test('core brings no component, no theme and nothing that draws', () => {
		const drawn = (file: string) =>
			/\.svelte$|\/theme\.ts$|\/Elements\//.test(file) ||
			(file.includes('node_modules') && !file.includes('/marked@'));
		expect(sizes.core.files.filter(drawn)).toEqual([]);
		expect(sizes.root.files.filter(drawn).length).toBeGreaterThan(20);
	});
});
