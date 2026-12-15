/**
 * Thank-yous between members. Isomorphic: the form explains the limits with
 * these and the server enforces them.
 */

import { POLICY } from '$lib/policy';

/** One thank-you as the pages show it. Plain text throughout. */
export interface ThanksView {
	id: string;
	/** Full names; the pages shorten them. */
	from: string;
	to: string;
	note: string;
	/** 0 when it was a note on its own. */
	eco: number;
	task: { id: string; title: string } | null;
	createdAt: string;
}

/** What a member can still give, for the forms. The server checks again. */
export interface GivingLimits {
	/** Their balance. */
	eco: number;
	/** What the daily limit on thanks still allows. */
	leftToday: number;
}

/** Someone the form on Home can be pointed at. */
export interface ThankablePerson {
	id: string;
	name: string;
	/** "Member · Lisbon". */
	description: string;
}

export interface ThanksInput {
	toUserId: string;
	eco: number;
	note: string;
	taskId: string | null;
}

export const THANKS_MESSAGES = {
	who: 'Pick who you want to thank.',
	note: 'Write a few words first.',
	noteLong: `Keep the note under ${POLICY.thanks.noteMax + 1} characters.`,
	eco: 'Pick one of the amounts.'
} as const;

export function validateThanks(raw: Record<string, unknown>): {
	value: ThanksInput | null;
	error: string | null;
} {
	const refuse = (error: string) => ({ value: null, error });
	const { toUserId, eco, taskId } = raw;
	const note = typeof raw.note === 'string' ? raw.note.trim() : '';
	if (typeof toUserId !== 'string' || !toUserId) return refuse(THANKS_MESSAGES.who);
	if (!note) return refuse(THANKS_MESSAGES.note);
	if (note.length > POLICY.thanks.noteMax) return refuse(THANKS_MESSAGES.noteLong);
	if (typeof eco !== 'number' || !POLICY.thanks.amounts.includes(eco))
		return refuse(THANKS_MESSAGES.eco);
	return {
		value: { toUserId, eco, note, taskId: typeof taskId === 'string' && taskId ? taskId : null },
		error: null
	};
}
