import { describe, expect, it } from 'vitest';
import {
	CONTACT_LIMITS,
	askState,
	canRequest,
	canSeeContact,
	isListed,
	reachLabel,
	requestExpiresAt,
	transition,
	type ContactOwner,
	type RequestCheck
} from './contact';

const viewer = { id: 'v', listed: true };
const owner = (contactMode: string, listed = true): ContactOwner => ({
	id: 'o',
	contactMode,
	listed
});

describe('isListed', () => {
	it('lists active members who finished onboarding, trial included', () => {
		expect(isListed({ membershipStatus: 'active', onboardingCompletedAt: new Date() })).toBe(true);
	});

	it('hides members who never finished onboarding', () => {
		expect(isListed({ membershipStatus: 'active', onboardingCompletedAt: null })).toBe(false);
	});

	it('hides standby and exited members', () => {
		const done = new Date();
		expect(isListed({ membershipStatus: 'standby', onboardingCompletedAt: done })).toBe(false);
		expect(isListed({ membershipStatus: 'exited', onboardingCompletedAt: done })).toBe(false);
	});
});

describe('canSeeContact', () => {
	it('always shows the owner their own details, whatever the mode', () => {
		for (const mode of ['nobody', 'request', 'all']) {
			expect(canSeeContact({ id: 'o', listed: true }, owner(mode), { accepted: false })).toBe(true);
		}
	});

	it('shows details to every listed member in mode all', () => {
		expect(canSeeContact(viewer, owner('all'), { accepted: false })).toBe(true);
	});

	it('shows details in mode request only after an accepted request', () => {
		expect(canSeeContact(viewer, owner('request'), { accepted: false })).toBe(false);
		expect(canSeeContact(viewer, owner('request'), { accepted: true })).toBe(true);
	});

	it('hides details from everyone in mode nobody, people accepted earlier included', () => {
		expect(canSeeContact(viewer, owner('nobody'), { accepted: true })).toBe(false);
	});

	it('treats an unknown or missing mode as nobody', () => {
		expect(canSeeContact(viewer, owner('everyone'), { accepted: true })).toBe(false);
		expect(
			canSeeContact(viewer, { id: 'o', contactMode: null, listed: true }, { accepted: true })
		).toBe(false);
	});

	it('shows nothing to a viewer who is not listed, or about an owner who is not', () => {
		expect(canSeeContact({ id: 'v', listed: false }, owner('all'), { accepted: false })).toBe(
			false
		);
		expect(canSeeContact(viewer, owner('all', false), { accepted: false })).toBe(false);
	});
});

describe('canRequest', () => {
	const base: RequestCheck = {
		requester: viewer,
		owner: owner('request'),
		hasOpen: false,
		sentToOwner: 0,
		sentLastDay: 0
	};

	it('allows a first request to a member who takes requests', () => {
		expect(canRequest(base)).toEqual({ ok: true });
	});

	it('refuses asking yourself', () => {
		const r = canRequest({ ...base, owner: { ...base.owner, id: 'v' } });
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.reason).toBe('self');
	});

	it('refuses members who are not on request', () => {
		for (const mode of ['nobody', 'all']) {
			const r = canRequest({ ...base, owner: owner(mode) });
			expect(r.ok === false && r.reason).toBe('not_on_request');
		}
	});

	it('refuses unlisted members on either side', () => {
		expect(canRequest({ ...base, owner: owner('request', false) })).toMatchObject({
			reason: 'not_listed',
			status: 403
		});
		expect(canRequest({ ...base, requester: { id: 'v', listed: false } })).toMatchObject({
			reason: 'not_listed'
		});
	});

	it('refuses a second open request', () => {
		expect(canRequest({ ...base, hasOpen: true })).toMatchObject({ reason: 'open_exists' });
	});

	it('stops at three requests to the same person, whatever their status', () => {
		expect(canRequest({ ...base, sentToOwner: 2 }).ok).toBe(true);
		expect(canRequest({ ...base, sentToOwner: CONTACT_LIMITS.perPerson })).toMatchObject({
			reason: 'per_person',
			status: 409
		});
	});

	it('stops at ten requests a day across everyone', () => {
		expect(canRequest({ ...base, sentLastDay: 9 }).ok).toBe(true);
		expect(canRequest({ ...base, sentLastDay: CONTACT_LIMITS.perDay })).toMatchObject({
			reason: 'per_day'
		});
	});
});

describe('transition', () => {
	const open = { status: 'open', requesterId: 'r', receiverId: 'o' };
	const accepted = { ...open, status: 'accepted' };

	it('lets the receiver accept or decline an open request', () => {
		expect(transition(open, 'o', 'accept')).toEqual({ ok: true, next: 'accepted' });
		expect(transition(open, 'o', 'decline')).toEqual({ ok: true, next: 'declined' });
	});

	it('does not let the requester answer their own request', () => {
		expect(transition(open, 'r', 'accept')).toMatchObject({ ok: false, status: 403 });
		expect(transition(open, 'r', 'decline')).toMatchObject({ ok: false, status: 403 });
	});

	it('lets only the requester withdraw', () => {
		expect(transition(open, 'r', 'withdraw')).toEqual({ ok: true, next: 'withdrawn' });
		expect(transition(open, 'o', 'withdraw')).toMatchObject({ ok: false, status: 403 });
	});

	it('lets only the receiver stop sharing an accepted request', () => {
		expect(transition(accepted, 'o', 'revoke')).toEqual({ ok: true, next: 'revoked' });
		expect(transition(accepted, 'r', 'revoke')).toMatchObject({ ok: false, status: 403 });
	});

	it('refuses an outsider', () => {
		for (const action of ['accept', 'decline', 'withdraw', 'revoke'] as const) {
			expect(transition(open, 'x', action)).toMatchObject({ ok: false, status: 403 });
		}
	});

	it('refuses answering a request that is no longer open', () => {
		for (const status of ['accepted', 'declined', 'withdrawn', 'expired', 'revoked']) {
			expect(transition({ ...open, status }, 'o', 'accept')).toMatchObject({
				ok: false,
				status: 409
			});
		}
		expect(transition(open, 'o', 'revoke')).toMatchObject({ ok: false, status: 409 });
	});
});

describe('askState', () => {
	it('reports a waiting request before the limits', () => {
		expect(askState({ hasOpen: true, sentToOwner: 3, sentLastDay: 10 })).toBe('sent');
	});

	it('reports the per-person limit, then the daily one', () => {
		expect(askState({ hasOpen: false, sentToOwner: 3, sentLastDay: 0 })).toBe('limit');
		expect(askState({ hasOpen: false, sentToOwner: 0, sentLastDay: 10 })).toBe('busy');
		expect(askState({ hasOpen: false, sentToOwner: 1, sentLastDay: 1 })).toBe('idle');
	});
});

describe('labels and dates', () => {
	it('describes how to reach someone without giving details', () => {
		expect(reachLabel('all')).toBe('Shares contact details');
		expect(reachLabel('request')).toBe('Contact details on request');
		expect(reachLabel('nobody')).toBe('No contact details shared');
		expect(reachLabel(null)).toBe('No contact details shared');
	});

	it('closes a request 30 days after it was sent', () => {
		const sent = new Date('2026-12-13T10:00:00Z');
		expect(requestExpiresAt(sent).toISOString()).toBe('2027-01-12T10:00:00.000Z');
	});
});
