import type { Extension } from './index.js';

// Math parsing rules
// Block math: supports both newline format ($$\nmath\n$$) and single-line format ($$math$$)
const blockRule = /^(\$\$)(?:\n((?:\\[\s\S]|[^\\])+?)\n\1(?:\n|$)|([^$\n]+?)\1(?=\s|$|$))/;
// Inline display math. A single dollar is not read by a regex: see `closingDollar`.
const inlineRule = /^\$\$(?!\$)((?:[^$\n]|\\\$)*?)\$\$(?!\d)/;
// LaTeX delimiters. LLMs emit these as often as dollars, so they produce the
// same `math` token: `\(`/`\)` inline, `\[`/`\]` display. Only the block form
// may span lines; an escaped backslash (`\\(`) is not a delimiter, which the
// charCode dispatch below rejects before any regex runs.
const inlineParenRule = /^\\\(([^\n]*?)\\\)/;
const inlineBracketRule = /^\\\[([^\n]*?)\\\]/;
const blockBracketRule = /^\\\[([\s\S]+?)\\\](?:\n|$)/;

// What makes numbers between two dollars money rather than a formula.
const currencyPatterns = {
	// Simple price patterns: $123, $123.45, $1,234.56
	simplePrice: /^\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?$/,
	// Multiple prices or numbers: "123, 456", "123.45, 678.90", "123 or 456"
	multipleNumbers: /^\d+(?:[.,]\d+)*(?:\s*[,;]\s*\d+(?:[.,]\d+)*)+$/,
	// Price ranges: "123-456", "123 - 456", "123 to 456"
	priceRange: /^\d+(?:\.\d{2})?\s*(?:-|to|or)\s*\d+(?:\.\d{2})?$/i,
	// A longer number is one only near a currency word
	number: /^\d+(?:[.,]\d+)*$/,
	currencyContext: /(?:price|cost|dollar|euro|pound|yen|currency|pay|buy|sell|expensive|cheap)/i
};

export const markedMath: Extension[] = [
	{
		name: 'math',
		level: 'block',
		tokenizer(this, src) {
			if (src.charCodeAt(0) === 92 /* \ */) {
				if (src.charCodeAt(1) !== 91 /* [ */) return;
				const latex = src.match(blockBracketRule);
				if (!latex) return;
				return {
					type: 'math',
					isInline: false,
					displayMode: true,
					raw: latex[0],
					text: latex[1].trim()
				} satisfies MathToken;
			}
			if (src.charCodeAt(0) !== 36 /* $ */) return;
			const match = src.match(blockRule);

			if (match) {
				// match[2] is multiline format, match[3] is single-line format
				const content = (match[2] || match[3]).trim();
				return {
					type: 'math',
					isInline: false,
					displayMode: true,
					raw: match[0],
					text: content
				} satisfies MathToken;
			}
		}
	},
	{
		name: 'math',
		level: 'inline',
		start(src) {
			for (let i = src.indexOf('$'); i !== -1; i = src.indexOf('$', i + 1)) {
				if (src[i + 1] === '$' ? inlineRule.test(src.slice(i)) : closingDollar(src, i) !== -1) {
					return i;
				}
			}
		},
		tokenizer(this, src, tokens) {
			// The rules are anchored on their opening delimiter; skip the regex
			// otherwise (see marked-br.ts) — this runs at every inline scan position.
			if (src.charCodeAt(0) === 92 /* \ */) {
				const open = src.charCodeAt(1);
				// `\\(` is an escaped backslash followed by a paren, never math.
				const displayMode = open === 91; /* [ */
				if (!displayMode && open !== 40 /* ( */) return;
				const latex = src.match(displayMode ? inlineBracketRule : inlineParenRule);
				if (!latex) return;
				return {
					type: 'math',
					isInline: true,
					displayMode,
					raw: latex[0],
					text: latex[1].trim()
				} satisfies MathToken;
			}
			if (src.charCodeAt(0) !== 36 /* $ */) return;
			if (src[1] !== '$') {
				const close = closingDollar(src, 0, tokens[tokens.length - 1]?.raw.slice(-1));
				if (close === -1) return;
				return {
					type: 'math',
					isInline: true,
					displayMode: false,
					raw: src.slice(0, close + 1),
					text: src.slice(1, close).trim()
				} satisfies MathToken;
			}
			const match = src.match(inlineRule);
			if (match) {
				return {
					type: 'math',
					isInline: true, // Inline tokenizer always produces inline math
					displayMode: true, // $$ = display mode styling, $ = inline styling
					raw: match[0],
					text: match[1].trim()
				} satisfies MathToken;
			}
		}
	}
];

/** An amount after its dollar: `12k`, `(3,400)`, `-5`, ` 199`. */
const AMOUNT = /^\s*[-+\u2212(]{0,2}\d/;
/** An amount and the prose after it, up to a dollar that is the next price's or a currency's (`A$`). */
const AMOUNT_IN_PROSE =
	/(?:[a-z]{2,}|[,;:.(])\s+$|[-\u2013\u2014/(,;:*_~]$|\s[a-z]{2,}\s(?:US|AU?|CA?|NZ|HK|SG?)$/i;

/**
 * The index of the dollar that closes the formula opened at `open`, or -1 when that dollar opens
 * none: it is a price, a currency (`US$`), a variable (`$HOME and $PATH`), or has no closing dollar.
 * The lexer and the streaming completer both ask here, so that they never disagree on a dollar.
 * It reads no further than the next dollar, so a line full of prices stays linear.
 */
export function closingDollar(
	text: string,
	open: number,
	before = text[open - 1],
	end = text.length
): number {
	let close = open + 1;
	for (; close < end && text[close] !== '$'; close++) {
		if (text[close] === '\n') return -1;
		if (text[close] === '\\') close++;
	}
	if (close >= end) return -1;
	const next = text[close + 1] ?? '';
	const content = text.slice(open + 1, close);
	if (content === '' || /\d/.test(next)) return -1;
	if (isCurrencyPattern(content, text, open)) return -1;
	const afterLetter = /[a-z]/i.test(before ?? '');
	if (/^\s/.test(content)) {
		// `US$ is strong`, `5$ or 6$`, and not `$ x + y $`.
		if (/[a-z\d]/i.test(before ?? '')) return -1;
	} else if (/\s$/.test(content) && /[\w$(\\{+-]/.test(next)) {
		// A space before this dollar and none after: it opens something of its own.
		return -1;
	}
	if (/\\[a-z]/i.test(content)) return close;
	if (AMOUNT.test(content) && AMOUNT_IN_PROSE.test(content)) return -1;
	// `A$AP and A$AP`
	if (afterLetter && /^[a-z][^\\^_=+<>]*\s/i.test(content)) return -1;
	return close;
}

/** Whether a dollar with no closing one looks like a formula still being typed. */
export function opensFormula(text: string, open: number): boolean {
	const rest = text.slice(open + 1, open + 40);
	if (!rest || /^[\s$]/.test(rest) || AMOUNT.test(rest)) return false;
	// `A$AP`, but not `CO$_2` nor `10$^{-3}`.
	if (/[a-z\d]/i.test(text[open - 1] ?? '') && !/^[\\^_{(]/.test(rest)) return false;
	// `$HOME first`, `$PATH.`
	return !/^[A-Z][A-Z\d_]{2,}(?:\s+[a-z]{2,}|[/:,.;!?)]|$)/.test(rest);
}

function isCurrencyPattern(content: string, fullSrc: string, dollarIndex: number): boolean {
	const amount = content.trim();
	return (
		currencyPatterns.simplePrice.test(amount) ||
		currencyPatterns.multipleNumbers.test(amount) ||
		currencyPatterns.priceRange.test(amount) ||
		(currencyPatterns.number.test(amount) &&
			currencyPatterns.currencyContext.test(
				fullSrc.slice(Math.max(0, dollarIndex - 50), dollarIndex + content.length + 50)
			))
	);
}

export type MathToken = {
	type: 'math';
	raw: string;
	text: string;
	isInline: boolean;
	displayMode: boolean;
};
