import { type StreamdownToken, type Extension } from './index.js';
import type { StreamdownContext } from '$lib/context.svelte.js';
import { getContext } from 'svelte';

// Footnote identifiers are word characters, `-` and `:` only. `[^\]\n]+` turned
// every regex character class written in prose (`[^\s]`, `[^,]`) into an empty
// footnote marker (upstream 9f72224). `:` is kept for the completer's
// `[^streamdown:footnote]` sentinel, which FootnoteRef.svelte renders as nothing.
const footnoteRegex = /^\[\^([\w:-]{1,200})\]:(?:[ \t]+|\n|$)([^\n]*(?:\n(?:[ \t]+[^\n]*)?)*)/;
const footnoteRefRegex = /^\[\^([\w:-]{1,200})\]/;
const footNoteLastLineRegex = /^[ \t]*?[>\-*][ ]|[`]{3,}$|^[ \t]*?[|].+[|]$/;
const safeGetContext = () => {
	try {
		return getContext<StreamdownContext>('streamdown');
	} catch (e) {
		return null;
	}
};

export function markedFootnote(): Extension[] {
	const ensureMaps = (tokenizer: any) => {
		const streamdown = safeGetContext();

		if (!streamdown) {
			if (!tokenizer.lexer.hasFootnotes) {
				tokenizer.lexer.footnotes = {
					refs: new Map<string, FootnoteRef>(),
					footnotes: new Map<string, Footnote>()
				};
				tokenizer.lexer.hasFootnotes = true;
			}

			return tokenizer.lexer.footnotes as {
				refs: Map<string, FootnoteRef>;
				footnotes: Map<string, Footnote>;
			};
		} else {
			return streamdown.footnotes;
		}
	};

	return [
		{
			name: 'footnote',
			level: 'block',
			tokenizer(this, src) {
				// Match FIRST. ensureMaps() calls Svelte's getContext(), which throws
				// (and is caught) whenever tokenizing happens outside component init —
				// 3.3 us per call. Running it before the regex charged that to every
				// block token in the document: 8.3 ms of the 13.0 ms it took to split a
				// 100 KB document into blocks.
				const match = footnoteRegex.exec(src);

				if (match) {
					const maps = ensureMaps(this);
					const [raw, label, text = ''] = match;
					let content = text.split('\n').reduce((acc, curr) => {
						return acc + '\n' + curr.replace(/^[ \t]+/, '');
					}, '');

					const contentLastLine = content.trimEnd().split('\n').pop();

					content +=
						// add lines after list, blockquote, codefence, and table
						contentLastLine && footNoteLastLineRegex.test(contentLastLine) ? '\n\n' : '';

					const lines = content.split('\n');

					const token: Footnote = {
						type: 'footnote',
						raw,
						label,
						lines,
						tokens: []
					};
					maps.footnotes.set(label, token);

					const ref = maps.refs.get(label);

					if (ref) {
						ref.content = token;
					}
					return token as any;
				}
			}
		},
		{
			name: 'footnoteRef',
			level: 'inline',
			tokenizer(this, src) {
				// Same ordering rule as the block tokenizer above: this one is an inline
				// extension, so it is dispatched at every inline scan position — so it also
				// gets a single-character guard before the regex.
				if (src.charCodeAt(0) !== 91 /* [ */) return;
				const match = footnoteRefRegex.exec(src);

				if (match) {
					const maps = ensureMaps(this);
					const [raw, label] = match;

					const footnote = maps.footnotes.get(label);

					const token: FootnoteRef = {
						type: 'footnoteRef',
						raw,
						label,
						content: footnote || {
							type: 'footnote',
							raw,
							label,
							lines: [],
							tokens: []
						}
					};
					maps.refs.set(label, token);
					return token;
				}
			}
		}
	];
}

/**
 * Represents a single footnote.
 */
export type Footnote = {
	type: 'footnote';
	raw: string;
	label: string;
	tokens: StreamdownToken[];
	lines: string[];
};

/**
 * Represents a reference to a footnote.
 */
export type FootnoteRef = {
	type: 'footnoteRef';
	raw: string;
	label: string;
	content: Footnote;
};

export type FootnoteToken = Footnote | FootnoteRef;
