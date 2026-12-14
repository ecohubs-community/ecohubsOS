import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$lib/email', () => ({ sendEmail: vi.fn() }));

const { buildRequestEmail, buildAcceptedEmail } = await import('./contact-emails');

describe('contact request emails', () => {
	const base = 'https://os.ecohubs.community';

	it('tells the receiver who asked, quotes the note, and links to Home', () => {
		const e = buildRequestEmail({
			receiverName: 'Tomás Ferreyra',
			requesterName: 'Elena Ventura',
			requesterDescription: 'Member, Valencia, Spain',
			note: 'Four families and a plot near Gandia.',
			createdAt: new Date('2026-12-13T10:00:00Z'),
			baseUrl: base
		});
		expect(e.subject).toBe('Elena Ventura asked for your contact details');
		expect(e.text).toContain('Hi Tomás,');
		expect(e.text).toContain('Four families and a plot near Gandia.');
		expect(e.text).toContain('January 12');
		expect(e.html).toContain(`href="${base}/"`);
	});

	it('escapes member text in the HTML', () => {
		const e = buildRequestEmail({
			receiverName: 'Tomás',
			requesterName: '<b>Eve</b>',
			requesterDescription: '',
			note: '<script>alert(1)</script> & "quotes"',
			createdAt: new Date(),
			baseUrl: base
		});
		expect(e.html).not.toContain('<script>');
		expect(e.html).not.toContain('<b>Eve</b>');
		expect(e.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;');
	});

	it('links the requester to the profile and carries no contact details', () => {
		const e = buildAcceptedEmail({
			requesterName: 'Elena Ventura',
			receiverName: 'Tomás Ferreyra',
			receiverId: 'u-42',
			baseUrl: base
		});
		expect(e.subject).toBe('Tomás Ferreyra accepted your request');
		expect(e.html).toContain(`${base}/members/u-42`);
		expect(e.text).not.toMatch(/@|wa\.me|t\.me/);
	});
});
