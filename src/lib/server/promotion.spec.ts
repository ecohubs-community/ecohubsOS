/**
 * Trial → Member promotion.
 *
 * Runs against the real schema so the group mirror and the audit row are
 * checked as written, not as a mock was told to expect.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb, seedUser } from './test/fixture';
import { eq } from 'drizzle-orm';
import * as schema from './db/schema';
import { POLICY, ROLE_GROUPS } from '$lib/policy';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));

const authentik = vi.hoisted(() => ({
	getAuthentikGroupByName: vi.fn(),
	getAuthentikUserByEmail: vi.fn(),
	addUserToAuthentikGroup: vi.fn()
}));
vi.mock('$lib/server/authentik', () => authentik);

const { promoteIfEligible, isEligibleForPromotion, retryPromotionIfDue, PROMOTION_RETRY_MS } =
	await import('./promotion');

const LEVEL = POLICY.levels.memberFromLevel;
/** XP at which LEVEL starts. */
const XP = 100 * LEVEL ** 2;
const asTrial = JSON.stringify([]);

beforeEach(() => {
	vi.clearAllMocks();
	authentik.getAuthentikGroupByName.mockResolvedValue('group-uuid');
	authentik.getAuthentikUserByEmail.mockResolvedValue(42);
	authentik.addUserToAuthentikGroup.mockResolvedValue(undefined);
});

async function reload(id: string) {
	const [row] = await db.select().from(schema.user).where(eq(schema.user.id, id));
	return row;
}

describe('promoteIfEligible', () => {
	it('grants Member in Authentik, mirrors it locally and records why', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: XP });

		const outcome = await promoteIfEligible(u.id);

		expect(outcome).toEqual({ kind: 'promoted' });
		expect(authentik.addUserToAuthentikGroup).toHaveBeenCalledWith('group-uuid', 42);
		expect(JSON.parse((await reload(u.id)).groups!)).toContain(ROLE_GROUPS.member);
		const events = await db
			.select()
			.from(schema.membershipEvents)
			.where(eq(schema.membershipEvents.userId, u.id));
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			fromRole: 'trial',
			toRole: 'member',
			actorUserId: null,
			reason: `Reached Level ${LEVEL}`
		});
	});

	it('leaves a trial member under the level alone', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: XP - 1 });

		expect(await promoteIfEligible(u.id)).toEqual({ kind: 'not_eligible' });
		expect(authentik.addUserToAuthentikGroup).not.toHaveBeenCalled();
	});

	it('does nothing for someone already a member — a re-run cannot double-apply', async () => {
		const u = await seedUser(db, { groups: JSON.stringify([ROLE_GROUPS.member]), xp: XP * 9 });

		expect(await promoteIfEligible(u.id)).toEqual({ kind: 'not_eligible' });
		expect(authentik.addUserToAuthentikGroup).not.toHaveBeenCalled();
	});

	it('does not promote a standby member — reactivation is a vote, not a level', async () => {
		const u = await seedUser(db, { groups: asTrial, membershipStatus: 'standby', xp: XP });

		expect(await promoteIfEligible(u.id)).toEqual({ kind: 'not_eligible' });
	});

	it('reads the row fresh, so a stale caller copy cannot promote twice', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: XP });

		await promoteIfEligible(u.id);
		await promoteIfEligible(u.id);

		expect(authentik.addUserToAuthentikGroup).toHaveBeenCalledTimes(1);
	});

	it('shares one attempt between concurrent callers — one Authentik call, one audit row', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: XP });

		const [a, b] = await Promise.all([promoteIfEligible(u.id), promoteIfEligible(u.id)]);

		expect(a).toEqual({ kind: 'promoted' });
		expect(b).toEqual({ kind: 'promoted' });
		expect(authentik.addUserToAuthentikGroup).toHaveBeenCalledTimes(1);
		const events = await db
			.select()
			.from(schema.membershipEvents)
			.where(eq(schema.membershipEvents.userId, u.id));
		expect(events).toHaveLength(1);
	});

	it('reads the level from the row, not from a caller', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: 0 });
		expect(await promoteIfEligible(u.id)).toEqual({ kind: 'not_eligible' });

		await db.update(schema.user).set({ xp: XP }).where(eq(schema.user.id, u.id));
		expect(await promoteIfEligible(u.id)).toEqual({ kind: 'promoted' });
	});

	it('reports an Authentik failure instead of throwing, and changes nothing locally', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: XP });
		authentik.addUserToAuthentikGroup.mockRejectedValue(new Error('403 forbidden'));

		const outcome = await promoteIfEligible(u.id);

		expect(outcome).toEqual({ kind: 'failed', error: '403 forbidden' });
		expect(JSON.parse((await reload(u.id)).groups!)).toEqual([]);
		const events = await db
			.select()
			.from(schema.membershipEvents)
			.where(eq(schema.membershipEvents.userId, u.id));
		expect(events).toHaveLength(0);
	});

	it('stops when the member exits while Authentik is answering', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: XP });
		authentik.getAuthentikUserByEmail.mockImplementation(async () => {
			await db
				.update(schema.user)
				.set({ membershipStatus: 'exited' })
				.where(eq(schema.user.id, u.id));
			return 42;
		});

		expect(await promoteIfEligible(u.id)).toEqual({ kind: 'not_eligible' });
		expect(authentik.addUserToAuthentikGroup).not.toHaveBeenCalled();
		expect(JSON.parse((await reload(u.id)).groups!)).toEqual([]);
	});

	it('does not report a promotion someone else applied meanwhile', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: XP });
		authentik.addUserToAuthentikGroup.mockImplementation(async () => {
			await db
				.update(schema.user)
				.set({ groups: JSON.stringify([ROLE_GROUPS.member]) })
				.where(eq(schema.user.id, u.id));
		});

		expect(await promoteIfEligible(u.id)).toEqual({ kind: 'not_eligible' });
		const events = await db
			.select()
			.from(schema.membershipEvents)
			.where(eq(schema.membershipEvents.userId, u.id));
		expect(events).toHaveLength(0);
	});

	it('reports a missing Authentik user', async () => {
		const u = await seedUser(db, { groups: asTrial, xp: XP });
		authentik.getAuthentikUserByEmail.mockResolvedValue(null);

		expect((await promoteIfEligible(u.id)).kind).toBe('failed');
	});
});

describe('isEligibleForPromotion', () => {
	it('treats unreadable groups as trial', () => {
		expect(isEligibleForPromotion({ groups: 'not json', membershipStatus: 'active' }, LEVEL)).toBe(
			true
		);
	});
});

describe('retryPromotionIfDue', () => {
	const trial = (id: string, xp = XP) => ({ id, xp, groups: asTrial, membershipStatus: 'active' });

	it('attempts an eligible trial member, then waits out the throttle', () => {
		const promote = vi.fn(async () => ({ kind: 'not_eligible' as const }));
		const t0 = 1_000_000;

		expect(retryPromotionIfDue(trial('r1'), t0, promote)).toBe(true);
		expect(retryPromotionIfDue(trial('r1'), t0 + PROMOTION_RETRY_MS - 1, promote)).toBe(false);
		expect(retryPromotionIfDue(trial('r1'), t0 + PROMOTION_RETRY_MS, promote)).toBe(true);
		expect(promote).toHaveBeenCalledTimes(2);
	});

	it('costs nothing for someone not eligible', () => {
		const promote = vi.fn(async () => ({ kind: 'not_eligible' as const }));

		expect(retryPromotionIfDue(trial('r2', XP - 1), 0, promote)).toBe(false);
		expect(
			retryPromotionIfDue(
				{ ...trial('r3'), groups: JSON.stringify([ROLE_GROUPS.member]) },
				0,
				promote
			)
		).toBe(false);
		expect(promote).not.toHaveBeenCalled();
	});
});
