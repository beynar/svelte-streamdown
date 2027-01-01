import type { CitationToken } from '../marked/marked-citations.js';
import { get } from './get.js';
import { runsCode } from './runs-code.js';

/** A source a citation names, with what can be shown of it. */
export type CitationSource<Source extends Record<string, any> = Record<string, any>> = {
	key: string;
	title: string | null;
	/** Never an address that would run code when followed. */
	url: URL | null;
	host: string | null;
	favicon: string | null;
	content: string | null;
	/** The entry of `sources`, as given. */
	source: Source;
};

const safeUrl = (url: string | null) => {
	if (url == null) return null;
	try {
		// The sources are often a model's. A source that would run code keeps its title and text.
		const parsed = new URL(url);
		return runsCode(parsed) ? null : parsed;
	} catch {
		return null;
	}
};

/** The entries of `sources` a citation names, in order. A key without an entry is left out. */
export const citationSources = <Source extends Record<string, any> = Record<string, any>>(
	token: Pick<CitationToken, 'keys'>,
	sources: Record<string, Source> | undefined
): CitationSource<Source>[] =>
	token.keys.flatMap((key) => {
		const source = get<Source>(sources, key);
		if (!source) return [];
		const url = safeUrl(source.url ?? source.href ?? source.link ?? source.source);
		return {
			key,
			title: source.title ?? source.name ?? source.author ?? null,
			url,
			host: url ? url.host.replace('www.', '') : null,
			favicon: url ? `https://www.google.com/s2/favicons?domain=${url.hostname}&sz=128` : null,
			content: source.content ?? source.text ?? source.summary ?? source.excerpt ?? null,
			source
		};
	});
