/**
 * Puckstack text → the board's Markdown.
 *
 * Puckstack stored text three ways: task descriptions as raw HTML from its
 * editor, comments and edited deliverables as sanitised HTML, and titles,
 * summaries, proof text and dispute reasons as plain text. Plain text is
 * kept raw when written and escaped, tags removed, on an edit
 * (`Tom &amp; Jerry`); Puckstack shows it as text either way, so a raw
 * `<Tab>` in a title was shown as written. Plain fields are therefore only
 * decoded (`toPlainText`, `plainToMarkdown`). Mixed fields go through
 * `toMarkdown`: text with tags through turndown, text without decoded and
 * kept as written, so line breaks and any Markdown its author typed survive.
 *
 * The board's renderer (`$lib/markdown`) is safe by construction; this strips
 * scripts and unsafe links anyway so the stored Markdown is clean in the
 * editor too.
 *
 * Plain Node (the importer runs without SvelteKit), so no `$lib` imports.
 */
import TurndownService from 'turndown';

const TAG = /<\/?[a-z][^>]*>/i;
const SAFE_LINK = /^(?:https?:|mailto:)/i;
const SAFE_IMAGE = /^https?:/i;

const REMOVED = new Set([
	'script',
	'style',
	'iframe',
	'object',
	'embed',
	'form',
	'input',
	'button',
	'select',
	'textarea',
	'noscript',
	'template',
	'svg',
	'math',
	'head',
	'title',
	'meta',
	'link'
]);

const NAMED: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};

/** `&amp;`, `&#39;`, `&#x27;`, `&nbsp;` … to their characters. Unknown names stay as written. */
export function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, ref: string) => {
		if (ref[0] === '#') {
			const code =
				ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
			if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return whole;
			return code === 0xa0 ? ' ' : String.fromCodePoint(code);
		}
		return NAMED[ref.toLowerCase()] ?? whole;
	});
}

/** `(`, `)` and spaces would end a Markdown link target early; `encodeURIComponent` keeps parentheses. */
function escapeUrlChar(ch: string): string {
	return ch === '(' ? '%28' : ch === ')' ? '%29' : encodeURIComponent(ch);
}

function createTurndown(): TurndownService {
	const td = new TurndownService({
		headingStyle: 'atx',
		codeBlockStyle: 'fenced',
		bulletListMarker: '-',
		emDelimiter: '*'
	});
	// A filter, not tag names: turndown's types know only HTML tags, not svg or math.
	td.remove((node) => REMOVED.has(node.nodeName.toLowerCase()));
	td.addRule('safeLink', {
		filter: (node) => node.nodeName === 'A',
		replacement(content, node) {
			const href = ((node as HTMLElement).getAttribute('href') ?? '').trim();
			if (!content.trim()) return '';
			if (!SAFE_LINK.test(href)) return content;
			return `[${content}](${href.replace(/[()\s]/g, escapeUrlChar)})`;
		}
	});
	// The renderer shows an image as its alt text only, so a picture in a
	// description becomes a link to it; anything not http(s) is dropped.
	td.addRule('imageAsLink', {
		filter: (node) => node.nodeName === 'IMG',
		replacement(_content, node) {
			const el = node as HTMLElement;
			const src = (el.getAttribute('src') ?? '').trim();
			if (!SAFE_IMAGE.test(src)) return '';
			const alt = (el.getAttribute('alt') ?? '').replace(/[[\]]/g, '').trim() || 'Image';
			return `[${alt}](${src.replace(/[()\s]/g, escapeUrlChar)})`;
		}
	});
	return td;
}

let turndown: TurndownService | undefined;

/**
 * A plain Puckstack text field (summary, proof text, dispute reason) as
 * Markdown: decoded and kept as written, tag-like text included.
 */
export function plainToMarkdown(text: string | null | undefined): string {
	return decodeEntities((text ?? '').trim())
		.replace(/\r\n?/g, '\n')
		.trim();
}

/** A mixed Puckstack text field (description, deliverable, comment) as Markdown. Empty in, empty out. */
export function toMarkdown(text: string | null | undefined): string {
	const raw = (text ?? '').trim();
	if (!raw) return '';
	if (!TAG.test(raw)) return plainToMarkdown(raw);
	turndown ??= createTurndown();
	return turndown
		.turndown(raw)
		.replace(/\u00a0/g, ' ')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** A title or name: entities decoded, whitespace collapsed, tag-like text kept. */
export function toPlainText(text: string | null | undefined): string {
	return decodeEntities(text ?? '')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Lower-cased words only, to compare a summary with the start of a description. */
function words(md: string): string {
	return md
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/**
 * One task's description: the quest description (step 1 only), the old
 * summary unless the description already opens with it, then the
 * description. Parts are Markdown already; empty ones are skipped.
 */
export function assembleDescription(parts: {
	questDescription?: string;
	summary: string;
	description: string;
}): string {
	const { questDescription = '', summary, description } = parts;
	const summaryWords = words(summary);
	const repeats = summaryWords !== '' && words(description).startsWith(summaryWords);
	return [questDescription, repeats ? '' : summary, description]
		.map((p) => p.trim())
		.filter(Boolean)
		.join('\n\n');
}
