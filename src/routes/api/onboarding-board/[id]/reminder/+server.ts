import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireStewardOrAdmin } from '$lib/server/authz';
import { db } from '$lib/server/db';
import { memberOnboarding } from '$lib/server/db/schema';
import { and, eq, isNull } from 'drizzle-orm';
import { sendEmail } from '$lib/email';
import { renderBrandedEmailHtml } from '$lib/server/member-onboarding/emailTemplates';
import { addEvent } from '$lib/server/member-onboarding/service';
import {
	alreadyDoneResponse,
	hasExpected,
	matchesExpected
} from '$lib/server/member-onboarding/already-done';
import { apiLogger, emailLogger } from '$lib/server/logger';

// POST — record (and optionally send) the manual login reminder.
// Body: { mode: 'send' | 'mark', subject?, body?, expectedReminderSentAt? }
//
// `expectedReminderSentAt` is the value the steward's board showed (ISO string
// or null). When present and the stored value has moved on, another steward
// already sent it: answer 409 with who and when, and send nothing. Without the
// field the endpoint behaves as it always did.
export const POST: RequestHandler = async ({ params, locals, request }) => {
	requireStewardOrAdmin(locals);

	const row = await db.query.memberOnboarding.findFirst({
		where: eq(memberOnboarding.id, params.id)
	});
	if (!row) error(404, 'Onboarding record not found');

	const payload = await request.json();
	const { mode, subject, body } = payload;
	if (mode !== 'send' && mode !== 'mark') error(400, 'mode must be "send" or "mark"');
	if (mode === 'send' && (!subject?.trim() || !body?.trim()))
		error(400, 'subject and body are required to send');

	const checked = hasExpected(payload, 'expectedReminderSentAt');
	if (checked && !matchesExpected(payload.expectedReminderSentAt, row.reminderSentAt)) {
		return alreadyDoneResponse(row.reminderSentBy, row.reminderSentAt);
	}

	const now = new Date();
	const update = { reminderSentAt: now, reminderSentBy: locals.user!.id, updatedAt: now };

	if (checked) {
		// Claim before sending, conditional on the value we just checked, so two
		// stewards pressing send at the same moment can't both get through.
		const claimed = await db
			.update(memberOnboarding)
			.set(update)
			.where(
				and(
					eq(memberOnboarding.id, row.id),
					row.reminderSentAt
						? eq(memberOnboarding.reminderSentAt, row.reminderSentAt)
						: isNull(memberOnboarding.reminderSentAt)
				)
			)
			.returning({ id: memberOnboarding.id });
		if (claimed.length === 0) {
			const fresh = await db.query.memberOnboarding.findFirst({
				where: eq(memberOnboarding.id, row.id)
			});
			return alreadyDoneResponse(fresh?.reminderSentBy, fresh?.reminderSentAt);
		}
	}

	if (mode === 'send') {
		try {
			await sendEmail({
				to: row.email,
				subject: subject.trim(),
				text: body,
				html: renderBrandedEmailHtml(body)
			});
		} catch (err) {
			emailLogger.error({ err, to: row.email }, 'Failed to send reminder email');
			if (checked) {
				// Nothing went out: put back what was there before the claim.
				await db
					.update(memberOnboarding)
					.set({ reminderSentAt: row.reminderSentAt, reminderSentBy: row.reminderSentBy })
					.where(and(eq(memberOnboarding.id, row.id), eq(memberOnboarding.reminderSentAt, now)));
			}
			error(500, `Failed to send reminder: ${err instanceof Error ? err.message : 'Unknown'}`);
		}
	}

	if (!checked) {
		await db.update(memberOnboarding).set(update).where(eq(memberOnboarding.id, row.id));
	}

	await addEvent(
		row.id,
		'reminder_sent',
		mode === 'send' ? 'Reminder email sent' : 'Reminder marked as sent (sent manually)',
		locals.user!.id
	);

	apiLogger.info({ onboardingId: row.id, mode }, 'Reminder recorded');
	return json({ success: true, reminderSentAt: now.toISOString() });
};
