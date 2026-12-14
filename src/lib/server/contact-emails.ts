/**
 * The two contact request emails.
 *
 * The receiver is told who asked, with the note and a link to Home. The
 * requester hears back only on accept, with a link to the profile and never
 * the details themselves: those stay in ecohubsOS, where "Stop sharing" can
 * take them back.
 *
 * Every piece of member text is HTML-escaped. Sending is best-effort: a failed
 * send is logged (without the note) and never fails the request.
 */

import { env } from '$env/dynamic/private';
import { sendEmail } from '$lib/email';
import { emailLogger } from '$lib/server/logger';
import { escapeHtml } from '$lib/utils/html';
import { firstName, formatDay } from '$lib/members';
import { requestExpiresAt } from '$lib/contact';

const FONT_INTER = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif`;
const FONT_PRIDI = `'Pridi', Georgia, 'Times New Roman', serif`;
const FONT_STORY = `'Fraunces', Georgia, serif`;

export function appUrl(): string {
	return (env.VITE_PUBLIC_APP_URL || 'https://os.ecohubs.community').replace(/\/$/, '');
}

export interface BuiltEmail {
	subject: string;
	text: string;
	html: string;
}

function shell(inner: string, footer: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f5f2ea;font-family:${FONT_INTER};color:#1c1917;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f5f2ea;">
	<tr><td align="center" style="padding:28px 16px;">
		<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;border:1px solid #e7e5e4;border-radius:18px;">
			<tr><td style="padding:28px;">
				<p style="margin:0 0 22px;font-family:${FONT_PRIDI};font-weight:600;font-size:19px;color:#064e3b;">ecohubs<span style="color:#059669;">OS</span></p>
				${inner}
				<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #f0eeea;font-size:13px;line-height:1.55;color:#57534e;">${footer}</p>
			</td></tr>
		</table>
	</td></tr>
</table>
</body>
</html>`;
}

function p(text: string): string {
	return `<p style="margin:12px 0 0;font-size:15.5px;line-height:1.6;">${text}</p>`;
}

function button(href: string, label: string): string {
	return `<a href="${escapeHtml(href)}" style="display:inline-block;margin-top:20px;padding:13px 24px;border-radius:999px;background:#064e3b;color:#ffffff;text-decoration:none;font-size:15px;font-weight:500;">${escapeHtml(label)}</a>`;
}

export interface RequestEmailInput {
	receiverName: string;
	requesterName: string;
	/** e.g. "Member, Valencia, Spain". */
	requesterDescription: string;
	note: string;
	createdAt: Date;
	baseUrl: string;
}

/** To the member who was asked. */
export function buildRequestEmail(i: RequestEmailInput): BuiltEmail {
	const closes = formatDay(requestExpiresAt(i.createdAt));
	const who = i.requesterDescription
		? `${i.requesterName} (${i.requesterDescription})`
		: i.requesterName;
	const requesterFirst = firstName(i.requesterName);
	const home = `${i.baseUrl}/`;
	const subject = `${i.requesterName} asked for your contact details`;
	const footer =
		'You get this because your profile is set to share contact details on request. You can change that under Your profile in ecohubsOS.';

	const text = `Hi ${firstName(i.receiverName)},

${who} would like to see your contact details. Their note:

"${i.note}"

Nothing is shared until you accept. Log in and answer on Home, where you can also read ${requesterFirst}'s profile. If you don't answer by ${closes}, the request closes.

Open the request: ${home}

${footer}
`;

	const html = shell(
		`<p style="margin:0;font-size:15.5px;line-height:1.6;">Hi ${escapeHtml(firstName(i.receiverName))},</p>
				${p(`${escapeHtml(who)} would like to see your contact details. Their note:`)}
				<p style="margin:12px 0 0;padding:12px 16px;border-radius:12px;background:#f5f2ea;font-family:${FONT_STORY};font-style:italic;font-size:15.5px;line-height:1.6;color:#292524;white-space:pre-wrap;">${escapeHtml(i.note)}</p>
				${p(`Nothing is shared until you accept. Log in and answer on Home, where you can also read ${escapeHtml(requesterFirst)}’s profile. If you don’t answer by ${escapeHtml(closes)}, the request closes.`)}
				${button(home, 'Open the request')}`,
		escapeHtml(footer)
	);
	return { subject, text, html };
}

export interface AcceptedEmailInput {
	requesterName: string;
	receiverName: string;
	receiverId: string;
	baseUrl: string;
}

/** To the member who asked, once the answer is yes. No contact details in it. */
export function buildAcceptedEmail(i: AcceptedEmailInput): BuiltEmail {
	const receiverFirst = firstName(i.receiverName);
	const profile = `${i.baseUrl}/members/${encodeURIComponent(i.receiverId)}`;
	const subject = `${i.receiverName} accepted your request`;
	const footer = `We don't put the details in this email, so they stay inside ecohubsOS, where ${receiverFirst} can stop sharing them.`;

	const text = `Hi ${firstName(i.requesterName)},

${i.receiverName} accepted your request. Their contact details are now on their profile in ecohubsOS.

See ${receiverFirst}'s profile: ${profile}

${footer}
`;

	const html = shell(
		`<p style="margin:0;font-size:15.5px;line-height:1.6;">Hi ${escapeHtml(firstName(i.requesterName))},</p>
				${p(`${escapeHtml(i.receiverName)} accepted your request. Their contact details are now on their profile in ecohubsOS.`)}
				${button(profile, `See ${receiverFirst}’s profile`)}`,
		escapeHtml(footer)
	);
	return { subject, text, html };
}

/** Send, and log a failure instead of throwing. Never logs the body. */
export async function sendQuietly(
	to: string,
	email: BuiltEmail,
	context: Record<string, unknown>
): Promise<boolean> {
	try {
		await sendEmail({ to, subject: email.subject, text: email.text, html: email.html });
		return true;
	} catch (err) {
		emailLogger.error({ err, ...context }, 'Contact request email failed');
		return false;
	}
}
