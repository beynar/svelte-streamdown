import {
	Lexer,
	Tokenizer,
	type MarkedToken,
	type RendererExtensionFunction,
	type Token,
	type TokenizerExtensionFunction,
	type TokenizerObject,
	type TokenizerStartFunction,
	type TokenizerThis,
	type Tokens,
	type TokensList
} from 'marked';
import { markedAlert, type AlertToken } from './marked-alert.js';
import { markedFootnote, type FootnoteToken } from './marked-footnotes.js';
import { markedMath, type MathToken } from './marked-math.js';
import { markedSub, markedSup, type SubSupToken } from './marked-subsup.js';
import { markedList, type ListItemToken, type ListToken } from './marked-list.js';
import { markedBr, type BrToken } from './marked-br.js';
import { markedHr, type HrToken } from './marked-hr.js';
import {
	markedTable,
	type TableToken,
	type THead,
	type TBody,
	type TFoot,
	type THeadRow,
	type TRow,
	type TH,
	type TD
} from './marked-table.js';
import {
	markedDl,
	type DescriptionDetailToken,
	type DescriptionListToken,
	type DescriptionTermToken,
	type DescriptionToken
} from './marked-dl.js';
import { markedAlign, type AlignToken } from './marked-align.js';
import { markedCitations, type CitationToken } from './marked-citations.js';
import { markedMdx, DEFAULT_TAGS, type MdxToken, type TagMatchers } from './marked-mdx.js';

export type GenericToken = {
	type: string;
	raw: string;
	tokens?: Token[];
} & Record<string, any>;

/** A Marked emphasis tokenizer override. Return false to use the default tokenizer. */
export type EmphasisTokenizer = NonNullable<TokenizerObject['emStrong']>;

export type Extension = {
	name: string;
	level: 'block' | 'inline';
	tokenizer: (
		this: TokenizerThis,
		src: string,
		tokens: Token[] | TokensList
	) => GenericToken | undefined;
	start?: TokenizerStartFunction;
	applyInBlockParsing?: boolean;
};

/**
 * A fenced code block. `lang` is the first word of the info string; everything
 * after it is `meta` (`undefined` when there is none).
 */
export type CodeToken = Tokens.Code & { meta?: string };

export type StreamdownToken =
	| Exclude<MarkedToken, Tokens.List | Tokens.ListItem | Tokens.Table | Tokens.Code>
	| CodeToken
	| ListToken
	| ListItemToken
	| MathToken
	| AlertToken
	| FootnoteToken
	| SubSupToken
	| BrToken
	| HrToken
	| TableToken
	| THead
	| TBody
	| TFoot
	| THeadRow
	| TRow
	| TH
	| TD
	| DescriptionListToken
	| DescriptionToken
	| DescriptionDetailToken
	| DescriptionTermToken
	| AlignToken
	| CitationToken
	| MdxToken;

// Re-export table types from marked-table
export type { TableToken, THead, TBody, TFoot, THeadRow, TRow, TH, TD } from './marked-table.js';

// Default plugin sets, in registration order. Built behind the options cache
// below, so the options object (and the regexes/closures inside each plugin) is
// built once per allowlist, not per chunk. The tokenizers are stateless at
// creation time — per-document state lives on the Lexer instance (e.g. footnotes
// maps, reference-link defs), so a fresh Lexer per call keeps documents isolated
// while the options are shared.
const defaultLexExtensions = (tags: TagMatchers): Extension[] => [
	markedHr,
	markedTable,
	...markedFootnote(),
	markedAlert,
	...markedMath,
	markedSub,
	markedSup,
	markedList,
	markedBr,
	markedDl,
	markedAlign,
	markedCitations,
	markedMdx(tags)
];

const defaultBlockExtensions = (tags: TagMatchers): Extension[] => [
	markedHr,
	...markedFootnote(),
	markedDl,
	markedTable,
	markedAlign,
	markedMdx(tags)
];

class StreamdownTokenizer extends Tokenizer {
	/**
	 * marked keeps the whole fence info string in `lang`, so ```ts title="x" {1}
	 * highlighted as plaintext, labelled the header with the entire string, downloaded
	 * as `file.txt` and — worst — missed `token.lang === 'mermaid'` (upstream d4ec6c0).
	 * Splitting here rather than walking lex()'s output costs one search per code
	 * token instead of a per-block tree walk, and it also reaches fences nested in
	 * lists and blockquotes, which a pass over the top-level tokens would not.
	 */
	override fences(src: string): CodeToken | undefined {
		const token = super.fences(src);
		if (token?.lang) {
			const end = token.lang.search(/\s/);
			if (end !== -1) {
				(token as CodeToken).meta = token.lang.slice(end + 1).trim() || undefined;
				token.lang = token.lang.slice(0, end);
			}
		}
		return token;
	}

	/**
	 * `~x~` is a subscript here, not GFM strikethrough (marked-subsup.ts). The old
	 * subscript rule shadowed single-tilde del by matching anything; now that it
	 * rejects whitespace, del would inherit exactly the sentences 716a5f0 is about
	 * (`20~25°C and 30~35°C` → del('~25°C and 30~')). Only `~~` opens a del.
	 */
	override del(src: string, maskedSrc: string, prevChar?: string) {
		if (src.charCodeAt(0) !== 126 /* ~ */ || src.charCodeAt(1) !== 126) return;
		return super.del(src, maskedSrc, prevChar);
	}
}

class CustomEmphasisTokenizer extends StreamdownTokenizer {
	constructor(private readonly emphasisTokenizer: EmphasisTokenizer) {
		super();
	}

	override emStrong(src: string, maskedSrc: string, prevChar?: string) {
		const token = this.emphasisTokenizer.call(this, src, maskedSrc, prevChar);
		return token === false ? super.emStrong(src, maskedSrc, prevChar) : token;
	}
}

const parseExtensions = (...extensions: Extension[]) => {
	const options: {
		gfm: boolean;
		tokenizer: Tokenizer;
		extensions: {
			block: TokenizerExtensionFunction[];
			inline: TokenizerExtensionFunction[];
			childTokens: Record<string, string[]>;
			renderers: Record<string, RendererExtensionFunction>;
			startBlock: TokenizerStartFunction[];
			startInline: TokenizerStartFunction[];
		};
	} = {
		gfm: true,
		tokenizer: new StreamdownTokenizer(),
		extensions: {
			block: [],
			inline: [],
			childTokens: {},
			renderers: {},
			startBlock: [],
			startInline: []
		}
	};

	extensions.forEach(({ level, name, tokenizer, ...rest }) => {
		if ('start' in rest && rest.start) {
			if (level === 'block') {
				options.extensions.startBlock!.push(rest.start as TokenizerStartFunction);
			} else {
				options.extensions.startInline!.push(rest.start as TokenizerStartFunction);
			}
		}
		if (tokenizer) {
			if (level === 'block') {
				options.extensions.block.push(tokenizer);
			} else {
				options.extensions.inline.push(tokenizer);
			}
		}
	});

	return options;
};

type LexerOptions = ReturnType<typeof parseExtensions>;

// Options objects are reusable across Lexer instances; cache them per (tag
// allowlist, user-extension array) — both referentially stable across chunks —
// so the hot path skips rebuilding ~20 tokenizer registrations and the mdx tag
// regexes on every streamed chunk. The cached object carries one shared
// Tokenizer whose `lexer` back-pointer marked re-stamps per Lexer construction —
// safe only because lexing is synchronous and never re-entrant across documents.
type OptionsCache = WeakMap<TagMatchers, WeakMap<Extension[], LexerOptions>>;

// Stand-in key for "no user extensions" so both cache levels stay WeakMaps —
// the `extensions = []` default allocates a fresh array on every call.
const NO_EXTENSIONS: Extension[] = [];

const cached = (
	cache: OptionsCache,
	tags: TagMatchers,
	extensions: Extension[],
	build: () => LexerOptions
): LexerOptions => {
	let byExtensions = cache.get(tags);
	if (!byExtensions) cache.set(tags, (byExtensions = new WeakMap()));
	const key = extensions.length === 0 ? NO_EXTENSIONS : extensions;
	let options = byExtensions.get(key);
	if (!options) byExtensions.set(key, (options = build()));
	return options;
};

const lexOptionsCache: OptionsCache = new WeakMap();
const blockOptionsCache: OptionsCache = new WeakMap();

const lexOptionsWithoutCitationsCache: OptionsCache = new WeakMap();

const getLexOptions = (
	extensions: Extension[],
	tags: TagMatchers,
	citations: boolean
): LexerOptions =>
	cached(citations ? lexOptionsCache : lexOptionsWithoutCitationsCache, tags, extensions, () =>
		parseExtensions(
			...defaultLexExtensions(tags).filter(
				(extension) => citations || extension !== markedCitations
			),
			...extensions
		)
	);

const getBlockOptions = (extensions: Extension[], tags: TagMatchers): LexerOptions =>
	cached(blockOptionsCache, tags, extensions, () =>
		parseExtensions(
			...defaultBlockExtensions(tags),
			...extensions.filter(
				({ level, applyInBlockParsing }) => level === 'block' && applyInBlockParsing
			)
		)
	);

// How deep a text may nest before the rest is drawn as plain text. Rendering recurses once per level,
// so without a limit 52 bytes (`>` fifty times, then a letter) overflow the stack and take the whole
// mounted tree with them, on hydration too. Measured on a first render in Chromium, on entasis, whose
// components are the heaviest a tag reaches: the stack ran out past 32 quotes, 16 list levels and 14
// tags, about 33 of the units below. It has to be a first render: once the JIT has warmed up the same
// code reaches more than twice as deep. Half of that leaves room for a host that is already deep.
const DEPTH_LIMIT = 16;
const DEPTH_COST: Record<string, number> = { list: 2, mdx: 2 };
// Marks are counted apart, so that a word in bold deep in a document stays bold: real text nests a
// few of them where it stands, and only a text written to do so nests more.
const MARK_LIMIT = 8;
const MARKS = new Set(['strong', 'em', 'del', 'link']);
// One level under whatever holds them, so they cannot add up to anything on their own.
const HOLDS_MARKS = new Set(['paragraph', 'text', 'heading']);
// Parts of something larger. They have no meaning, and no valid place in the page, on their own.
const STRUCTURAL = new Set([
	'list_item',
	'thead',
	'tbody',
	'tfoot',
	'tr',
	'th',
	'td',
	'description',
	'descriptionTerm',
	'descriptionDetail'
]);

const plainText = (raw: string) => ({ type: 'text', raw, text: raw }) as StreamdownToken;

const limitDepth = (
	tokens: StreamdownToken[],
	budget: number,
	marks: number = MARK_LIMIT
): StreamdownToken[] =>
	tokens.map((token) => {
		const children = (token as { tokens?: StreamdownToken[] }).tokens;
		if (!children?.length) return token;
		const free = STRUCTURAL.has(token.type) || HOLDS_MARKS.has(token.type);
		const isMark = MARKS.has(token.type);
		const left = free || isMark ? budget : budget - (DEPTH_COST[token.type] ?? 1);
		const marksLeft = isMark ? marks - 1 : marks;
		// What reaches here has a source: the parts that do not are the free ones above.
		if (left < 0 || marksLeft < 0) return plainText((token as { raw: string }).raw);
		(token as { tokens?: StreamdownToken[] }).tokens = limitDepth(children, left, marksLeft);
		return token;
	});

const emphasisTokenizers = new WeakMap<EmphasisTokenizer, CustomEmphasisTokenizer>();

const getEmphasisTokenizer = (override: EmphasisTokenizer) => {
	let tokenizer = emphasisTokenizers.get(override);
	if (!tokenizer) {
		tokenizer = new CustomEmphasisTokenizer(override);
		emphasisTokenizers.set(override, tokenizer);
	}
	return tokenizer;
};

const lexWith = (
	read: (lexer: Lexer, markdown: string) => StreamdownToken[],
	markdown: string,
	extensions: Extension[],
	tags: TagMatchers,
	citations: boolean,
	emphasisTokenizer?: EmphasisTokenizer
): StreamdownToken[] => {
	try {
		const options = getLexOptions(extensions, tags, citations);
		const lexer = new Lexer(
			emphasisTokenizer
				? { ...options, tokenizer: getEmphasisTokenizer(emphasisTokenizer) }
				: options
		);
		return limitDepth(read(lexer, markdown), DEPTH_LIMIT);
	} catch (error) {
		// The lexer recurses too. Too deep for it is text that is too deep to be anything else.
		if (error instanceof RangeError) return [plainText(markdown)];
		throw error;
	}
};

const readBlocks = (lexer: Lexer, markdown: string) =>
	lexer
		.lex(markdown)
		.filter((token) => token.type !== 'space' && token.type !== 'footnote') as StreamdownToken[];

const readInline = (lexer: Lexer, markdown: string) =>
	lexer.inlineTokens(markdown) as StreamdownToken[];

export const lex = (
	markdown: string,
	extensions: Extension[] = [],
	tags: TagMatchers = DEFAULT_TAGS,
	citations = true,
	emphasisTokenizer?: EmphasisTokenizer
): StreamdownToken[] =>
	lexWith(readBlocks, markdown, extensions, tags, citations, emphasisTokenizer);

/** Inline tokens only: a heading or a list marker in `markdown` stays literal text. */
export const lexInline = (
	markdown: string,
	extensions: Extension[] = [],
	tags: TagMatchers = DEFAULT_TAGS,
	citations = true,
	emphasisTokenizer?: EmphasisTokenizer
): StreamdownToken[] =>
	lexWith(readInline, markdown, extensions, tags, citations, emphasisTokenizer);

/**
 * Opaque incremental state for `parseBlocks`. Create one per Streamdown
 * instance (or per simulated stream) and pass it on every call: append-only
 * content updates then re-lex only the last couple of blocks instead of the
 * whole document. Any non-append update falls back to a full parse.
 *
 * Everything here is sized so the append path costs O(live tail), never
 * O(document): `offsets`/`keptBefore` are prefix sums so the seal point is an
 * array lookup, and `blocks` is a persistent array whose tail is truncated and
 * re-pushed instead of being rebuilt with a `filter` callback every chunk.
 */
export type ParseBlocksCache = {
	/** the content the cache describes (held by reference, never copied); '' = cold */
	content: string;
	/** every block token's raw (including space/footnote tokens) in document order */
	raws: string[];
	/** parallel to raws: whether the token is part of the rendered block list */
	keep: boolean[];
	/** prefix sums: offsets[i] = start index of raws[i]; offsets[raws.length] = content.length */
	offsets: number[];
	/** prefix sums: keptBefore[i] = number of kept tokens among raws[0..i) */
	keptBefore: number[];
	/** persistent list of kept raws; only its tail is rewritten on append */
	blocks: string[];
	/**
	 * What kind of update the last call was. Rendering skips the streaming
	 * animation on a `bulk` one — a replacement, or an append far larger than any
	 * streamed chunk — where ~10k spans would otherwise all animate in one frame.
	 */
	lastUpdate: 'first' | 'stream' | 'bulk';
};

export const createParseBlocksCache = (): ParseBlocksCache => ({
	content: '',
	raws: [],
	keep: [],
	offsets: [0],
	keptBefore: [0],
	blocks: [],
	lastUpdate: 'first'
});

// Number of trailing rendered blocks that stay "live" (re-lexed every chunk).
// 2 covers constructs that merge backward as they stream in — e.g. a paragraph
// line becoming a table once its delimiter row arrives, or a setext heading.
const SEAL_SLACK = 2;

// Stride spot checks over the sealed prefix per append (see `appendable`), on
// top of the per-block-start probes. The sealed region was compared
// byte-for-byte while it was live, so this only has to catch a caller that
// swapped in a different, longer document.
const SEAL_PROBES = 16;

/**
 * A Lexer used only to slice a document into top-level block raws.
 *
 * `Tokenizer.list()` recurses into every list item's text purely to decide
 * whether the list is loose — `raw` is already final by then — and it marks that
 * recursion by setting `state.top = false` first. `Tokenizer.blockquote()` also
 * recurses, but its `raw` genuinely depends on the result (continuation lines are
 * folded into a nested list/blockquote token), and it sets `state.top = true`.
 * So dropping every nested call made with `top === false` removes the whole
 * list-item subtree parse without changing a single raw.
 */
class SplitLexer extends Lexer {
	override blockTokens(src: string, tokens: any = [], lastParagraphClipped = false): any {
		if (!this.state.top) {
			// Lexer.blockTokens() sets state.top = true on exit; the skip must too.
			this.state.top = true;
			return tokens;
		}
		return super.blockTokens(src, tokens, lastParagraphClipped);
	}
	/** Extensions (dl, table) tokenize cell/term text inline; raws never depend on it. */
	override inlineTokens(src: string, tokens: any = []): any {
		return tokens;
	}
}

const blockTokensOf = (markdown: string, extensions: Extension[], tags: TagMatchers) => {
	try {
		return new SplitLexer(getBlockOptions(extensions, tags)).blockTokens(markdown, []);
	} catch (error) {
		// One block, for `lex` to deal with.
		if (error instanceof RangeError) return [{ type: 'paragraph', raw: markdown, text: markdown }];
		throw error;
	}
};

/**
 * Is `markdown` an append to `cache.content`?
 *
 * The live region [offset, cache.content.length) is compared exactly — that is
 * the only region whose segmentation can still change. The sealed prefix is only
 * sampled, never scanned: a complete `markdown.startsWith(cache.content)` was
 * 93% of parseBlocks' streaming cost (676 ms of 727 ms over a 100 KB /
 * 5028-chunk stream) and is the single reason the append path was O(N) per chunk
 * rather than O(tail).
 *
 * Two families of samples, both O(sealed blocks) and not O(sealed characters):
 * the first character of every sealed block (`cache.offsets` already holds those
 * positions), which catches any edit that moves a block boundary or rewrites a
 * block's first character — the shape a real out-of-band edit takes; plus
 * SEAL_PROBES evenly spaced characters, which catch a wholesale document swap.
 * A same-length edit in the middle of a sealed block can still slip through; see
 * the streaming contract in the README.
 *
 * Note this compares source against source, not source against `raws`: marked's
 * tokenizers normalize (e.g. the list tokenizer rewrites a trailing space as a
 * newline), so raws are not always literal slices of the input.
 */
const appendable = (
	markdown: string,
	cache: ParseBlocksCache,
	cut: number,
	offset: number
): boolean => {
	const content = cache.content;
	for (let i = offset; i < content.length; i++) {
		if (markdown.charCodeAt(i) !== content.charCodeAt(i)) return false;
	}
	if (offset === 0) return true;
	for (let b = 0; b < cut; b++) {
		const i = cache.offsets[b];
		if (markdown.charCodeAt(i) !== content.charCodeAt(i)) return false;
	}
	const step = offset > SEAL_PROBES ? offset / SEAL_PROBES : 1;
	for (let f = 0; f < offset; f += step) {
		const i = f | 0;
		if (markdown.charCodeAt(i) !== content.charCodeAt(i)) return false;
	}
	return markdown.charCodeAt(offset - 1) === content.charCodeAt(offset - 1);
};

// An append this large in a single update is a paste or a "show all", not a
// streamed chunk. Real streams arrive in tens of characters, and even a client
// that batches renders to one frame at ~1000 tokens/s adds a few hundred; the
// harm — thousands of spans starting a CSS animation in the same frame — only
// begins well past this. ponytail: heuristic; a prop if anyone needs to tune it.
const BULK_APPEND_CHARS = 2048;

const updateKind = (
	isAppend: boolean,
	previousLength: number,
	length: number
): ParseBlocksCache['lastUpdate'] => {
	if (!isAppend) return previousLength === 0 ? 'first' : 'bulk';
	return length - previousLength > BULK_APPEND_CHARS ? 'bulk' : 'stream';
};

export const parseBlocks = (
	markdown: string,
	extensions: Extension[] = [],
	cache?: ParseBlocksCache,
	tags: TagMatchers = DEFAULT_TAGS
): string[] => {
	// Whether this call extends the content the cache already described — decided
	// by the same probe the fast path uses, so the contiguity fallback below still
	// counts as an append for the animation's purposes.
	let isAppend = false;
	const previousLength = cache?.content.length ?? 0;
	if (cache && cache.content.length > 0 && markdown.length > cache.content.length) {
		// Append-only update: seal everything except the last SEAL_SLACK rendered
		// blocks and re-lex only the tail. offsets[] are prefix sums over raws, so
		// the seal point costs one array read instead of a running sum.
		let cut = cache.raws.length;
		let liveBlocks = 0;
		while (cut > 0 && liveBlocks < SEAL_SLACK) {
			cut--;
			if (cache.keep[cut]) liveBlocks++;
		}
		const offset = cache.offsets[cut];

		if (appendable(markdown, cache, cut, offset)) {
			isAppend = true;
			const tailTokens = blockTokensOf(markdown.slice(offset), extensions, tags);
			let tailLength = 0;
			for (const token of tailTokens) tailLength += token.raw.length;

			// Contiguity guard: if the lexer normalized the tail (so raws no longer
			// reconstruct the input), the offsets cannot be trusted — full reparse.
			if (offset + tailLength === markdown.length) {
				const keptAtCut = cache.keptBefore[cut];
				cache.raws.length = cut;
				cache.keep.length = cut;
				cache.offsets.length = cut + 1;
				cache.keptBefore.length = cut + 1;
				cache.blocks.length = keptAtCut;
				let pos = offset;
				let kept = keptAtCut;
				for (const token of tailTokens) {
					const raw = token.raw;
					const keep = token.type !== 'space' && token.type !== 'footnote';
					cache.raws.push(raw);
					cache.keep.push(keep);
					pos += raw.length;
					cache.offsets.push(pos);
					if (keep) {
						cache.blocks.push(raw);
						kept++;
					}
					cache.keptBefore.push(kept);
				}
				cache.content = markdown;
				cache.lastUpdate = updateKind(isAppend, previousLength, markdown.length);
				// Copy out: callers (Svelte `$derived`, the perf harness) diff block
				// lists by identity, so handing back the persistent array would read as
				// "nothing changed". slice() is a memcpy with no per-element callback.
				return cache.blocks.slice();
			}
		}
	}

	// Full parse (first call, non-append update, or contiguity fallback).
	const tokens = blockTokensOf(markdown, extensions, tags);
	if (cache) {
		cache.raws.length = 0;
		cache.keep.length = 0;
		cache.offsets.length = 1;
		cache.keptBefore.length = 1;
		cache.blocks.length = 0;
		let pos = 0;
		let kept = 0;
		for (const token of tokens) {
			const raw = token.raw;
			const keep = token.type !== 'space' && token.type !== 'footnote';
			cache.raws.push(raw);
			cache.keep.push(keep);
			pos += raw.length;
			cache.offsets.push(pos);
			if (keep) {
				cache.blocks.push(raw);
				kept++;
			}
			cache.keptBefore.push(kept);
		}
		cache.lastUpdate = updateKind(isAppend, previousLength, markdown.length);
		// Only trust the cache for future appends if raws reconstruct the input.
		cache.content = pos === markdown.length ? markdown : '';
		return cache.blocks.slice();
	}
	const blocks: string[] = [];
	for (const token of tokens) {
		if (token.type !== 'space' && token.type !== 'footnote') blocks.push(token.raw);
	}
	return blocks;
};

export { compileTags, DEFAULT_TAGS } from './marked-mdx.js';

export type {
	TagMatchers,
	MathToken,
	AlertToken,
	FootnoteToken,
	SubSupToken,
	BrToken,
	HrToken,
	AlignToken,
	CitationToken,
	MdxToken
};
