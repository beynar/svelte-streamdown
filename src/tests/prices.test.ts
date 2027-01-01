import { describe, expect, test } from 'vitest';
import { lex } from '$lib/marked/index.js';
import { parseIncompleteMarkdown } from '$lib/utils/parse-incomplete-markdown.js';

// What a message shows, as Block draws it: completed, then lexed. Formulas read `[[x]]`, subscripts
// `{{x}}`, and everything else is its own text.
const read = (source: string) => {
	const draw = (tokens: any[]): string =>
		tokens
			.map((token) =>
				token.type === 'math'
					? `[[${token.text}]]`
					: token.type === 'sub'
						? `{{${draw(token.tokens)}}}`
						: token.tokens?.length
							? draw(token.tokens)
							: (token.text ?? token.raw)
			)
			.join('');
	return draw(lex(parseIncompleteMarkdown(source, { live: true })));
};

describe('a dollar that is money or a sign', () => {
	test.each([
		'People cost $12k; est. margin $(3k).',
		'$(3,400) for Costco.',
		'About $5M and then $(1.2M), net $3.8M.',
		'-$5 and -$(6) or $-7 and $-8 total',
		'$20/month or $(200)/year',
		'Revenue: $5M–$(6)M',
		'We pay $5,000 in A$ or US$ 20.',
		'The US$ is strong.',
		'Between $ 5 and $ 10 each.',
		'Cost is $ 199 or $ 299',
		'Cost: 5$ or 6$ each',
		'Set $HOME and $PATH first.',
		'Set $HOME first.',
		'A$AP Rocky and A$AP Ferg',
		'I have $5, you have $'
	])('%s', (source) => {
		expect(read(source)).toBe(source);
	});

	test('a price does not stop the marks after it from closing while streaming', () => {
		expect(parseIncompleteMarkdown('Costs $(3k) and **bold')).toBe('Costs $(3k) and **bold**');
	});

	test('prices in table cells stay prices', () => {
		const table = '| Plan | Price |\n|---|---|\n| A | $(5k) |\n| B | $12k / $(3k) |';
		expect(parseIncompleteMarkdown(table)).toBe(table);
		expect(read(table)).not.toContain('[[');
	});
});

describe('a dollar that opens a formula', () => {
	test.each([
		['$3x$ is nice', '[[3x]] is nice'],
		['$5x + 3$ and $y$', '[[5x + 3]] and [[y]]'],
		['$(3+x)^2$ expands', '[[(3+x)^2]] expands'],
		['$2 \\text{ if } x$ ok', '[[2 \\text{ if } x]] ok'],
		['$10^{-3}$ m', '[[10^{-3}]] m'],
		['$ x + y $ and $ 5 + 3 $', '[[x + y]] and [[5 + 3]]'],
		['$\\alpha $ and $x $ too', '[[\\alpha]] and [[x]] too'],
		['$n$th, CO$_2$ and 10$^{-3}$', '[[n]]th, CO[[_2]] and 10[[^{-3}]]'],
		['$|x|$ is the norm', '[[|x|]] is the norm'],
		['$a \\$ b$', '[[a \\$ b]]'],
		['costs $5 and $$x$$', 'costs $5 and [[x]]'],
		['Math $x + y$ costs $199 and $a = b', 'Math [[x + y]] costs $199 and [[a = b]]']
	])('%s', (source, expected) => {
		expect(read(source)).toBe(expected);
	});
});

describe('a tilde that means "about"', () => {
	test.each([
		'Around ~$300k-~$400k a year',
		'About ~5-~10 min',
		'It grew by ~20%',
		'~$300k',
		'It takes ~5 to ~10 minutes'
	])('%s', (source) => {
		expect(read(source)).toBe(source);
	});

	test('a subscript is still one', () => {
		expect(read('H~2~O, x~n~ and ~2~')).toBe('H{{2}}O, x{{n}} and {{2}}');
		expect(read('CO~2')).toBe('CO{{2}}');
	});
});
