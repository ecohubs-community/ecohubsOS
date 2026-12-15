<script lang="ts">
	import { marked } from 'marked';
	import DOMPurify from 'dompurify';

	interface Props {
		source?: string;
		/**
		 * HTML that is already safe, from `renderMarkdown` in `$lib/markdown`.
		 * Pages rendered on the server pass this: DOMPurify needs a browser.
		 */
		safeHtml?: string;
		class?: string;
	}

	let { source = '', safeHtml, class: className = '' }: Props = $props();

	marked.setOptions({ gfm: true, breaks: true });

	let html = $derived.by(() => {
		if (safeHtml !== undefined) return safeHtml;
		const raw = marked.parse(source ?? '', { async: false }) as string;
		return DOMPurify.sanitize(raw, {
			ALLOWED_TAGS: [
				'p',
				'br',
				'strong',
				'em',
				'u',
				'code',
				'pre',
				'blockquote',
				'ul',
				'ol',
				'li',
				'h1',
				'h2',
				'h3',
				'h4',
				'h5',
				'h6',
				'a',
				'hr',
				'table',
				'thead',
				'tbody',
				'tr',
				'th',
				'td',
				'del',
				'span'
			],
			ALLOWED_ATTR: ['href', 'title', 'rel', 'target'],
			ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/|#)/i,
			ADD_ATTR: ['target']
		});
	});
</script>

<div class={`markdown-view text-[15px] leading-relaxed text-stone-800 ${className}`}>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by DOMPurify above, or built safe by renderMarkdown -->
	{@html html}
</div>

<style>
	.markdown-view :global(h1),
	.markdown-view :global(h2),
	.markdown-view :global(h3),
	.markdown-view :global(h4) {
		font-family: var(--font-serif);
		font-weight: 500;
		margin: 1em 0 0.4em;
		line-height: 1.25;
		color: var(--color-ecohubs-text);
	}
	.markdown-view :global(h1) {
		font-size: 1.6em;
	}
	.markdown-view :global(h2) {
		font-size: 1.35em;
	}
	.markdown-view :global(h3) {
		font-size: 1.15em;
	}
	.markdown-view :global(p) {
		margin: 0.7em 0;
		line-height: 1.55;
	}
	/* Tailwind's preflight strips list-style from ul/ol globally, so
	   markdown-rendered lists render as un-bulleted indented blocks
	   unless we restore the markers here. */
	.markdown-view :global(ul),
	.markdown-view :global(ol) {
		padding-left: 1.4em;
		margin: 0.6em 0;
		list-style-position: outside;
	}
	.markdown-view :global(ul) {
		list-style-type: disc;
	}
	.markdown-view :global(ol) {
		list-style-type: decimal;
	}
	/* Nested lists step the marker down for readability. */
	.markdown-view :global(ul ul) {
		list-style-type: circle;
	}
	.markdown-view :global(ul ul ul) {
		list-style-type: square;
	}
	.markdown-view :global(ol ol) {
		list-style-type: lower-alpha;
	}
	.markdown-view :global(ol ol ol) {
		list-style-type: lower-roman;
	}
	.markdown-view :global(li) {
		margin: 0.2em 0;
	}
	/* "Loose" markdown lists wrap each item in <p>; without this its
	   default margin opens a gap inside every list item. */
	.markdown-view :global(li > p) {
		margin: 0;
	}
	.markdown-view :global(a) {
		color: var(--color-ecohubs-dark);
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--color-ecohubs-dark) 40%, transparent);
		text-underline-offset: 3px;
	}
	.markdown-view :global(a:hover) {
		text-decoration-color: var(--color-ecohubs-dark);
	}
	.markdown-view :global(code) {
		background: var(--color-stone-100);
		padding: 0.1em 0.35em;
		border-radius: 4px;
		font-family: var(--font-mono);
		font-size: 0.85em;
	}
	.markdown-view :global(pre) {
		background: var(--color-stone-50);
		border: 1px solid var(--color-stone-200);
		padding: 0.8em 1em;
		border-radius: 12px;
		overflow-x: auto;
	}
	.markdown-view :global(pre code) {
		background: transparent;
		padding: 0;
	}
	.markdown-view :global(blockquote) {
		border-left: 3px solid var(--color-stone-300);
		padding-left: 1em;
		margin: 0.8em 0;
		color: var(--color-stone-600);
	}
	.markdown-view :global(table) {
		border-collapse: collapse;
		margin: 0.8em 0;
	}
	.markdown-view :global(th),
	.markdown-view :global(td) {
		border: 1px solid var(--color-stone-200);
		padding: 0.4em 0.7em;
	}
	.markdown-view :global(th) {
		background: var(--color-stone-50);
		font-weight: 600;
		text-align: left;
	}
	.markdown-view :global(hr) {
		border-color: var(--color-stone-200);
		margin: 1.2em 0;
	}
	/* No stray gap above the first block or below the last one in a card. */
	.markdown-view > :global(:first-child) {
		margin-top: 0;
	}
	.markdown-view > :global(:last-child) {
		margin-bottom: 0;
	}
</style>
