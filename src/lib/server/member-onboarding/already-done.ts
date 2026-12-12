/**
 * "Check before acting" for the two steward actions on the onboarding board:
 * the login reminder and the buddy-call invitation.
 *
 * Two stewards can have the same member open. Instead of a claim button, the
 * client sends the value it last saw (`expectedReminderSentAt`,
 * `expectedBuddyCallInvitedAt`). If the stored value has moved since, someone
 * else already did it, and the endpoint answers 409 with who and when rather
 * than sending a second email.
 */
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { user as userTable } from '$lib/server/db/schema';
import { personDisplayName } from './service';

/** True when the request body carries the expected-value field at all. */
export function hasExpected(payload: unknown, key: string): boolean {
	return (
		typeof payload === 'object' &&
		payload !== null &&
		Object.prototype.hasOwnProperty.call(payload, key)
	);
}

/**
 * Does the stored timestamp still match what the client last saw?
 *
 * Compared at whole seconds: the columns are SQLite `timestamp` integers, so
 * the ISO string the board sent out always ends in `.000Z`.
 */
export function matchesExpected(expected: unknown, stored: Date | null | undefined): boolean {
	if (expected === null || expected === undefined || expected === '') return !stored;
	if (typeof expected !== 'string' || !stored) return false;
	const t = Date.parse(expected);
	if (Number.isNaN(t)) return false;
	return Math.floor(t / 1000) === Math.floor(stored.getTime() / 1000);
}

/** 409 body naming who already did it and when. */
export async function alreadyDoneResponse(
	byUserId: string | null | undefined,
	at: Date | null | undefined
): Promise<Response> {
	let by: string | null = null;
	if (byUserId) {
		const u = await db.query.user.findFirst({ where: eq(userTable.id, byUserId) });
		if (u) by = personDisplayName(u);
	}
	const date = at
		? at.toLocaleDateString('en-US', {
				year: 'numeric',
				month: 'short',
				day: 'numeric',
				timeZone: 'UTC'
			})
		: null;

	let message: string;
	if (date) message = `Already done by ${by ?? 'another steward'} on ${date}.`;
	else message = 'Someone else changed this while you had it open.';

	return json({ message, by, at: at?.toISOString() ?? null }, { status: 409 });
}
