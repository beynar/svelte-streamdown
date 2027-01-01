import { getContext, onMount, setContext, untrack } from 'svelte';
import type { HighlightTheme } from '@tanstack/highlight/theme';
import {
	defaultTranslations,
	type Controls,
	type ResolvedControls,
	type Snippets,
	type StreamdownProps,
	type Translations
} from '../context.svelte.js';
import type { Theme } from '../theme.js';
import {
	compileTags,
	createParseBlocksCache,
	DEFAULT_TAGS,
	lex,
	lexInline,
	parseBlocks,
	type StreamdownToken,
	type TagMatchers
} from '../marked/index.js';
import type { Footnote, FootnoteRef } from '../marked/marked-footnotes.js';
import { hasUnclosedFence } from '../utils/fence.js';
import { normalizeHtmlIndentation } from '../utils/normalize-html-indentation.js';
import { parseIncompleteMarkdown as completeMarkdown } from '../utils/parse-incomplete-markdown.js';

/** What a renderer has already settled for its elements, read when one needs it. */
export type StreamdownRenderer = {
	/** The classes of every element, complete: nothing is merged into it. */
	readonly theme?: Theme;
	readonly highlightTheme?: HighlightTheme;
	/** The element that holds the document. */
	readonly element?: HTMLElement;
};

/**
 * One document being read: it cuts the text into blocks, and holds what every element of it asks
 * for (`useStreamdown()`). It draws nothing.
 */
export class StreamdownContext<Source extends Record<string, any> = Record<string, any>> {
	#options: StreamdownProps<Source>;
	#renderer: StreamdownRenderer;
	// Per-instance incremental state: append-only content updates re-lex only
	// the last couple of blocks instead of the whole document.
	#cache = createParseBlocksCache();

	footnotes = {
		refs: new Map<string, FootnoteRef>(),
		footnotes: new Map<string, Footnote>()
	};

	isMounted = false;

	// `customTags` and the keys of `mdxComponents`, compiled once per allowlist identity and shared by
	// the lexer and the streaming completer, so the two can never disagree about what counts as a tag.
	readonly tags: TagMatchers = $derived.by(() => {
		const { customTags, mdxComponents, literalTagContent } = this.#options;
		const names = [...(customTags ?? []), ...Object.keys(mdxComponents ?? {})];
		// With nothing to compile, share DEFAULT_TAGS: the lexer options cache is
		// keyed on this object, so a private copy per instance would rebuild and
		// retain its own ~20 tokenizer registrations for no reason.
		return names.length === 0 && !literalTagContent?.length
			? DEFAULT_TAGS
			: compileTags(names, literalTagContent);
	});

	#source = $derived.by(() => {
		const content = this.#options.content ?? '';
		return this.#options.normalizeHtmlIndentation ? normalizeHtmlIndentation(content) : content;
	});

	/**
	 * The source of each block, to be drawn one by one with `readBlock`: a chunk added to the text
	 * changes the last ones only. Under `static` and `inline` the text is one block.
	 */
	readonly blocks: string[] = $derived.by(() =>
		this.#options.static || this.#options.inline
			? [this.#source]
			: parseBlocks(this.#source, this.#options.extensions, this.#cache, this.tags)
	);

	/** Whether the last block stops inside a code fence that is still being written. */
	// Only the tail of a live stream can be mid-fence: a static render is finished by definition.
	readonly incomplete: boolean = $derived.by(() => {
		if (this.#options.static || this.#options.inline || this.blocks.length === 0) return false;
		return hasUnclosedFence(this.blocks[this.blocks.length - 1]);
	});

	// A bracket only means a citation when there is something to cite. The rule takes the whole
	// bracket before any other can see it, so without sources it would keep a tag inside one from
	// reaching its component. A consumer's own snippet renders citations without `sources`.
	// Derived on its own so that new `sources` do not re-lex a block unless this answer changes.
	readonly citations: boolean = $derived.by(
		() => Object.keys(this.sources ?? {}).length > 0 || !!this.snippets.inlineCitation
	);

	/** Every string, `translations` merged over `defaultTranslations`, so no element falls back itself. */
	readonly translations: Translations = $derived.by(() => ({
		alert: { ...defaultTranslations.alert, ...this.#options.translations?.alert },
		controls: { ...defaultTranslations.controls, ...this.#options.translations?.controls }
	}));

	readonly controls: ResolvedControls = $derived.by(() => resolveControls(this.#options.controls));

	readonly animation: { enabled: boolean } & StreamdownProps['animation'] = $derived.by(() => {
		const animation = this.#options.animation;
		if (!animation?.enabled) return { enabled: false };
		return {
			enabled: true,
			animateOnMount: animation.animateOnMount ?? false,
			type: animation.type || 'blur',
			duration: animation.duration || 500,
			timingFunction: animation.timingFunction || 'ease-in',
			tokenize: animation.tokenize || 'word'
		};
	});

	#blockStyle = $derived.by(() =>
		this.animation.enabled
			? `animation-name: sd-${this.animation.type};
animation-duration: ${this.animation.duration}ms;
animation-timing-function: ${this.animation.timingFunction};
animation-iteration-count: 1;
animation-fill-mode: forwards;`
			: undefined
	);

	constructor(options: StreamdownProps<Source>, renderer: StreamdownRenderer = {}) {
		this.#options = options;
		this.#renderer = renderer;
		setContext('streamdown', this);
		if (this.animation.animateOnMount) {
			this.isMounted = true;
		}
		onMount(() => {
			this.isMounted = true;
		});
		$effect(() => {
			this.isMounted = this.animation.enabled;
		});
	}

	/** The style that plays the animation on a block. Its keyframes are named `sd-<type>`. */
	get animationBlockStyle() {
		return getContext('POPOVER') ? undefined : this.#blockStyle;
	}

	/** The same for one word, or one character, of the text. */
	get animationTextStyle() {
		const style = this.animationBlockStyle;
		return style
			? `${style}
white-space: pre-wrap;
display: inline-block;
text-decoration: inherit;`
			: undefined;
	}

	/** False while rendering a bulk update (a replacement or a paste-sized append); `readBlock` captures it per update. */
	get animateUpdate() {
		// A streamed chunk keeps animating; a replacement or a bulk append (the
		// demo's "Show All" is an append of 95% of the document) renders plain.
		// The first parse stays animatable so `animateOnMount` keeps its meaning.
		return this.#cache.lastUpdate !== 'bulk';
	}

	get element() {
		return this.#renderer.element;
	}
	get content() {
		return this.#options.content;
	}
	get parseIncompleteMarkdown() {
		return this.#options.parseIncompleteMarkdown;
	}
	get defaultOrigin() {
		return this.#options.defaultOrigin;
	}
	get allowedLinkPrefixes() {
		return this.#options.allowedLinkPrefixes ?? ANY_PREFIX;
	}
	get allowedImagePrefixes() {
		return this.#options.allowedImagePrefixes ?? ANY_PREFIX;
	}
	get blockedLink() {
		return this.#options.blockedLink ?? 'badge';
	}
	/** Snippets are props like the others: read by name. */
	get snippets(): Snippets<Source> {
		return this.#options;
	}
	get theme() {
		return this.#renderer.theme as Theme;
	}
	get baseTheme() {
		return this.#options.baseTheme;
	}
	get highlightTheme() {
		return this.#renderer.highlightTheme as HighlightTheme;
	}
	get highlightLanguages() {
		return this.#options.highlightLanguages;
	}
	get highlightThemes() {
		return this.#options.highlightThemes;
	}
	get mermaidConfig() {
		return this.#options.mermaidConfig;
	}
	get peleOptions() {
		return this.#options.peleOptions;
	}
	get katexConfig() {
		return this.#options.katexConfig;
	}
	get renderHtml() {
		return this.#options.renderHtml;
	}
	get sources() {
		return this.#options.sources;
	}
	get inlineCitationsMode() {
		return this.#options.inlineCitationsMode ?? 'carousel';
	}
	get codeBlockMaxHeight() {
		return this.#options.codeBlockMaxHeight;
	}
	get tableMaxHeight() {
		return this.#options.tableMaxHeight;
	}
	get lineNumbers() {
		return this.#options.lineNumbers ?? false;
	}
	get children() {
		return this.#options.children;
	}
	get extensions() {
		return this.#options.extensions;
	}
	get icons() {
		return this.#options.icons;
	}
	get mdxComponents() {
		return this.#options.mdxComponents;
	}
	get components() {
		return this.#options.components;
	}
}

const ANY_PREFIX = ['*'];

// `controls` is sugar: `false` turns every control off, `true`/undefined
// turns them all on, and each section is a boolean or an object of the
// same shape. Flatten it once so components stay boolean lookups.
const resolveControls = (controls: Controls | undefined): ResolvedControls => {
	const sections = typeof controls === 'object' && controls !== null ? controls : {};
	const resolve = (section: boolean | Record<string, any> | undefined) => {
		const config = typeof section === 'object' && section !== null ? section : {};
		const enabled = controls === false || section === false ? false : (config.enabled ?? true);
		const download = config.download;
		return {
			enabled,
			copy: enabled && config.copy !== false,
			download: enabled && download !== false,
			filename: typeof download === 'object' && download !== null ? download.filename : undefined
		};
	};
	const code = resolve(sections.code);
	const table = resolve(sections.table);
	const mermaid = resolve(sections.mermaid);
	const tableSection = typeof sections.table === 'object' && sections.table ? sections.table : {};
	const mermaidSection =
		typeof sections.mermaid === 'object' && sections.mermaid ? sections.mermaid : {};
	return {
		code: code.enabled,
		codeCopy: code.copy,
		codeDownload: code.download,
		codeDownloadFilename: code.filename ?? 'file',
		table: table.enabled,
		tableCopy: table.copy,
		tableDownload: table.download,
		tableDownloadFilename: table.filename ?? 'table',
		tableFullscreen: table.enabled && tableSection.fullscreen !== false,
		tableCsvSeparator: tableSection.csvSeparator ?? ',',
		mermaid: mermaid.enabled,
		mermaidDownload: mermaid.download,
		mermaidDownloadFilename: mermaid.filename ?? 'diagram',
		// Wheel zoom is a gesture, not a button: it stays on unless it is
		// turned off explicitly or every control is.
		mermaidMouseWheelZoom: controls !== false && mermaidSection.mouseWheelZoom !== false
	};
};

/**
 * Starts reading a document. Call it while the component that draws it initialises, with its props
 * (reactive: getters, or what `$props()` returns), then draw each of its `blocks` with `readBlock`.
 */
export const createStreamdown = <Source extends Record<string, any> = Record<string, any>>(
	props: StreamdownProps<Source>,
	renderer?: StreamdownRenderer
) => new StreamdownContext<Source>(props, renderer);

/**
 * Reads one block of a document: its tokens, and whether they may animate. Call it while the
 * component that draws the block initialises, with getters for what changes.
 */
export const readBlock = (
	streamdown: StreamdownContext<any>,
	block: {
		/** The text of the block: an item of `streamdown.blocks`, or any Markdown. */
		readonly source: string;
		/** The text is finished: nothing left open in it is closed. */
		readonly static?: boolean;
		/** One line of inline Markdown: no block is parsed, so none can wrap it. */
		readonly inline?: boolean;
		/** The block still being streamed into, the only one whose tail may be cut. */
		readonly live?: boolean;
	}
): { readonly tokens: StreamdownToken[]; readonly animate: boolean } => {
	const complete = $derived(!block.static && streamdown.parseIncompleteMarkdown !== false);
	const view = $derived.by(() => {
		const tokens = (block.inline ? lexInline : lex)(
			complete
				? completeMarkdown(block.source.trim(), { tags: streamdown.tags, live: block.live })
				: block.source,
			streamdown.extensions,
			streamdown.tags,
			streamdown.citations
		);
		// Decided when this block's text changes and deliberately not tracked: a
		// bulk update renders plain, and the next streamed chunk must not
		// retroactively animate the blocks it left untouched.
		return { tokens, animate: untrack(() => streamdown.animateUpdate) };
	});
	return {
		get tokens() {
			return view.tokens;
		},
		get animate() {
			return view.animate;
		}
	};
};
