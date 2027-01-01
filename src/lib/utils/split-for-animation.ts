/** The pieces a text is animated by, in order. The spaces between words are pieces of their own. */
export const splitForAnimation = (text: string, by: 'word' | 'char' = 'word'): string[] =>
	text.split(by === 'word' ? /(\s+)/ : /(.)/).filter((piece) => piece.length > 0);
