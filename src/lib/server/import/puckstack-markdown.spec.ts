import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '$lib/markdown';
import {
	assembleDescription,
	decodeEntities,
	plainToMarkdown,
	toMarkdown,
	toPlainText
} from './puckstack-markdown';

/** What the board would put on the page, checked for anything executable. */
function expectSafe(md: string) {
	const html = renderMarkdown(md);
	expect(html).not.toMatch(/<script/i);
	expect(html).not.toMatch(/<iframe/i);
	expect(html).not.toMatch(/href="\s*javascript:/i);
	expect(html).not.toMatch(/<[a-z][^>]*\son[a-z]+=/i);
	return html;
}

describe('toMarkdown', () => {
	it('converts editor HTML to Markdown', () => {
		const md = toMarkdown(
			'<h2>Plan</h2><p>Plant <strong>three</strong> trees, <em>soon</em>.</p><ul><li>Dig</li><li>Water</li></ul>'
		);
		expect(md).toBe('## Plan\n\nPlant **three** trees, *soon*.\n\n-   Dig\n-   Water');
		expectSafe(md);
	});

	it('removes scripts, styles, frames and forms with their content', () => {
		const md = toMarkdown(
			'<p>Plant <strong>three</strong> trees</p><script>steal()</script><style>p{}</style>' +
				'<iframe src="https://evil.example"></iframe><form><input value="x"><button>Go</button></form>'
		);
		expect(md).toBe('Plant **three** trees');
		expectSafe(md);
	});

	it('keeps http(s) and mailto links, and only the text of any other link', () => {
		const md = toMarkdown(
			'<p><a href="https://ecohubs.community/a (b)">site</a> <a href="mailto:hi@example.com">mail</a> ' +
				'<a href="javascript:alert(1)">click</a> <a href="data:text/html,x">data</a></p>'
		);
		expect(md).toContain('[site](https://ecohubs.community/a%20%28b%29)');
		expect(md).toContain('[mail](mailto:hi@example.com)');
		expect(md).toContain('click');
		expect(md).not.toContain('javascript:');
		expect(md).not.toContain('data:');
		const html = expectSafe(md);
		expect(html).toContain('href="https://ecohubs.community/a%20%28b%29"');
	});

	it('turns an http(s) image into a link and drops any other image', () => {
		const md = toMarkdown(
			'<p><img src="https://cdn.example/a.webp" alt="Garden"><img src="javascript:x" onerror="steal()"></p>'
		);
		expect(md).toBe('[Garden](https://cdn.example/a.webp)');
		expectSafe(md);
	});

	it('escapes text that would otherwise read as Markdown or HTML', () => {
		const md = toMarkdown('<p>1. not a list &lt;b&gt;bold&lt;/b&gt; &amp; *stars*</p>');
		expect(md).toBe('1\\. not a list <b>bold</b> & \\*stars\\*');
		const html = expectSafe(md);
		expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
		expect(html).toContain('*stars*');
	});

	it('decodes plain escaped text and keeps it as written, line breaks included', () => {
		expect(toMarkdown('Tom &amp; Jerry &#39;s &quot;garden&quot;')).toBe(`Tom & Jerry 's "garden"`);
		expect(toMarkdown('First line\r\nSecond **line**')).toBe('First line\nSecond **line**');
	});

	it('keeps non-breaking spaces as plain spaces', () => {
		expect(toMarkdown('<p>a&nbsp;b</p>')).toBe('a b');
		expect(toMarkdown('a&nbsp;b')).toBe('a b');
	});

	it('gives empty for nothing', () => {
		expect(toMarkdown(null)).toBe('');
		expect(toMarkdown('   ')).toBe('');
		expect(toMarkdown('<p></p>')).toBe('');
	});

	it('leaves no raw HTML for the renderer to show as text', () => {
		const md = toMarkdown('<div><span class="x">Hello</span> <u>there</u></div>');
		expect(md).toBe('Hello there');
	});
});

describe('decodeEntities', () => {
	it('decodes named, decimal and hex references and leaves unknown ones', () => {
		expect(decodeEntities('&lt;&#60;&#x3c;&#X3C;&apos;&#x27;&bogus;&#0;')).toBe(
			`<<<<''&bogus;&#0;`
		);
	});
});

describe('toPlainText', () => {
	it('decodes entities and collapses whitespace', () => {
		expect(toPlainText('  Fix   the\n gate &amp; fence ')).toBe('Fix the gate & fence');
		expect(toPlainText(null)).toBe('');
	});

	it('keeps tag-like text, which Puckstack showed as written', () => {
		expect(toPlainText('Press <Tab> to indent')).toBe('Press <Tab> to indent');
	});
});

describe('plainToMarkdown', () => {
	it('decodes and keeps everything else, line breaks and angle brackets included', () => {
		expect(plainToMarkdown(' Use <b>care</b>\r\nTom &amp; Jerry ')).toBe(
			'Use <b>care</b>\nTom & Jerry'
		);
		expect(plainToMarkdown(undefined)).toBe('');
	});
});

describe('assembleDescription', () => {
	it('puts the summary first, then the description', () => {
		expect(
			assembleDescription({ summary: 'Fix the gate', description: 'The latch is broken.' })
		).toBe('Fix the gate\n\nThe latch is broken.');
	});

	it('puts a quest description before both', () => {
		expect(
			assembleDescription({
				questDescription: 'For the garden.',
				summary: 'Fix the gate',
				description: 'Now.'
			})
		).toBe('For the garden.\n\nFix the gate\n\nNow.');
	});

	it('drops a summary the description already opens with, and empty parts', () => {
		expect(
			assembleDescription({
				summary: 'Fix the gate!',
				description: '**Fix the gate**, then oil it.'
			})
		).toBe('**Fix the gate**, then oil it.');
		expect(
			assembleDescription({ questDescription: '', summary: '', description: 'Only this.' })
		).toBe('Only this.');
	});
});
