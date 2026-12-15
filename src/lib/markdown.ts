/**
 * Markdown to HTML that is safe to `{@html}` on the server and in the browser.
 *
 * Safe by construction rather than by sanitising afterwards (DOMPurify needs a
 * DOM, so it can't run during server rendering):
 *
 * - raw HTML in the source is shown as text, never parsed;
 * - links keep only http(s), mailto, and same-site paths; any other link is
 *   shown as its text;
 * - images are shown as their alt text (members attach photos to proofs
 *   instead, which the server checks).
 *
 * Everything else is marked's own output, which escapes text and code.
 */
import { Marked, type Tokens } from 'marked';

const SAFE_HREF = /^(?:https?:\/\/|mailto:|\/(?![/\\])|#)/i;

function escapeHtml(s: string): string {
	return s
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

const md = new Marked({
	gfm: true,
	breaks: true,
	async: false,
	renderer: {
		html({ text }: Tokens.HTML | Tokens.Tag) {
			return escapeHtml(text);
		},
		link(token: Tokens.Link) {
			const inner = this.parser.parseInline(token.tokens);
			const href = token.href.trim();
			if (!SAFE_HREF.test(href)) return inner;
			const external = !href.startsWith('/') && !href.startsWith('#');
			return `<a href="${escapeHtml(href)}"${
				external ? ' target="_blank" rel="noopener noreferrer nofollow"' : ''
			}>${inner}</a>`;
		},
		image({ text }: Tokens.Image) {
			return escapeHtml(text);
		}
	}
});

export function renderMarkdown(source: string): string {
	return md.parse(source ?? '') as string;
}
