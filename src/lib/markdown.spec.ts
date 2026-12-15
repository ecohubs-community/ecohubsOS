import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';

describe('renderMarkdown', () => {
	it('renders the everyday formatting', () => {
		const html = renderMarkdown('**Bold** and *soft*\n\n- one\n- two\n\n`code`');
		expect(html).toContain('<strong>Bold</strong>');
		expect(html).toContain('<em>soft</em>');
		expect(html).toContain('<li>one</li>');
		expect(html).toContain('<code>code</code>');
	});

	it('keeps http(s) and mailto links, opening outside links in a new tab', () => {
		expect(renderMarkdown('[plan](https://example.org/a?b=1&c=2)')).toContain(
			'<a href="https://example.org/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer nofollow">plan</a>'
		);
		expect(renderMarkdown('[mail](mailto:hi@example.org)')).toContain(
			'href="mailto:hi@example.org"'
		);
		expect(renderMarkdown('[task](/tasks/abc)')).toContain('<a href="/tasks/abc">task</a>');
	});

	it.each([
		['javascript link', '[x](javascript:alert(1))'],
		['mixed-case javascript link', '[x](JaVaScRiPt:alert(1))'],
		['javascript link with leading space', '[x]( javascript:alert(1))'],
		['entity-encoded javascript link', '[x](&#106;avascript:alert(1))'],
		['data link', '[x](data:text/html;base64,PHNjcmlwdD4=)'],
		['protocol-relative link', '[x](//evil.example)'],
		['backslash link', '[x](/\\evil.example)'],
		['autolink with javascript', '<javascript:alert(1)>']
	])('drops a %s, keeping its text', (_name, source) => {
		const html = renderMarkdown(source);
		expect(html).not.toMatch(/<a\b/);
		expect(html.toLowerCase()).not.toContain('href');
	});

	it.each([
		['script tag', '<script>alert(1)</script>'],
		['image with onerror', '<img src=x onerror=alert(1)>'],
		['inline tag', 'Hello <b onclick="alert(1)">there</b>'],
		['iframe', '<iframe src="https://evil.example"></iframe>']
	])('shows raw HTML as text: %s', (_name, source) => {
		const html = renderMarkdown(source);
		expect(html).not.toMatch(/<(script|img|b|iframe)\b/i);
		expect(html).toContain('&lt;');
	});

	it('shows an image as its alt text', () => {
		const html = renderMarkdown('![the hub](https://example.org/x.png) ![y](javascript:alert(1))');
		expect(html).not.toMatch(/<img\b/);
		expect(html).toContain('the hub');
	});

	it('escapes quotes in a link so the attribute cannot be broken out of', () => {
		const html = renderMarkdown('[x](https://example.org/"onmouseover="alert(1))');
		expect(html).not.toMatch(/"\s*onmouseover=/);
	});
});
