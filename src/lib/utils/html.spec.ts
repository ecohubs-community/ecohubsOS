import { describe, expect, it } from 'vitest';
import { escapeHtml } from './html';

describe('escapeHtml', () => {
	it('escapes markup and both quote kinds', () => {
		expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
			'&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;'
		);
	});

	it('escapes ampersands first, so entities are not double-decoded', () => {
		expect(escapeHtml('&lt;')).toBe('&amp;lt;');
	});
});
