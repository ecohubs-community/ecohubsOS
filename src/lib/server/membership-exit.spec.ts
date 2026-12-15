import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb, seedTask, seedUser } from './test/fixture';
import { eq } from 'drizzle-orm';
import * as schema from './db/schema';

const { db } = createTestDb();

vi.mock('$lib/server/db', () => ({ db }));

// Every external system is stubbed. The point of these tests is the *ordering*
// and the failure handling — that a Discord outage cannot leave someone half
// removed, and that the local status change lands regardless.
const authentik = vi.hoisted(() => ({
	getAuthentikGroupByName: vi.fn(async () => 'group-uuid'),
	getAuthentikUserByEmail: vi.fn(async () => 42),
	removeUserFromAuthentikGroup: vi.fn(async () => {}),
	setAuthentikUserActive: vi.fn(async () => {})
}));
vi.mock('$lib/server/authentik', () => authentik);

const listmonk = vi.hoisted(() => ({ unsubscribeFromNewsletter: vi.fn(async () => true) }));
vi.mock('$lib/server/listmonk', () => listmonk);

const discord = vi.hoisted(() => ({
	removeDiscordMemberRole: vi.fn(async () => true),
	sendDiscordMessage: vi.fn(async () => true)
}));
vi.mock('$lib/server/discord', () => discord);

vi.mock('$lib/server/promotion', () => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' }))
}));

// Only the Discord-id fallback still reads Offcoin, until the Offcoin code goes.
const offcoinMembers = vi.hoisted(() => ({ get: vi.fn() }));
const offcoin = vi.hoisted(() => ({
	getOffcoinClient: vi.fn(),
	memberAlias: vi.fn((id: string) => `puckstack:ws:${id}`),
	withMemberAlias: vi.fn((id: string, op: (alias: string) => unknown) => op(`puckstack:ws:${id}`))
}));
vi.mock('$lib/server/offcoin', () => offcoin);

const { executeExit } = await import('./membership-exit');
const { credit } = await import('./ledger');

beforeEach(() => {
	vi.clearAllMocks();
	authentik.getAuthentikGroupByName.mockResolvedValue('group-uuid');
	authentik.getAuthentikUserByEmail.mockResolvedValue(42);
	authentik.setAuthentikUserActive.mockResolvedValue(undefined);
	listmonk.unsubscribeFromNewsletter.mockResolvedValue(true);
	discord.removeDiscordMemberRole.mockResolvedValue(true);
	offcoinMembers.get.mockResolvedValue({ aliases: ['puckstack:ws:ps1', 'discord:12345'] });
	offcoin.getOffcoinClient.mockReturnValue({ members: offcoinMembers });
});

describe('executeExit', () => {
	it('puts a task they hold back on the list before zeroing, without penalty', async () => {
		const poster = await seedUser(db);
		const u = await seedUser(db, { eco: 40 });
		const t = await seedTask(db, { creatorId: poster.id, state: 'in_review', assigneeId: u.id });

		await executeExit(u.id, 'Left the community', null);

		const [after] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, t.id));
		expect(after).toMatchObject({ state: 'open', assigneeId: null });
		const rows = await db
			.select()
			.from(schema.ledgerEntries)
			.where(eq(schema.ledgerEntries.userId, u.id));
		expect(rows.map((r) => r.kind)).toEqual(['adjustment']);
	});

	it('sets the status, which is what actually denies access', async () => {
		const u = await seedUser(db);
		const result = await executeExit(u.id, 'Left the community', null);

		expect(result.statusSet).toBe(true);
		const [after] = await db.select().from(schema.user).where(eq(schema.user.id, u.id));
		expect(after.membershipStatus).toBe('exited');
		expect(after.exitReason).toBe('Left the community');
	});

	it('deactivates the Authentik account, not just the groups', async () => {
		// Group removal alone would leave them able to sign in — a trial member is
		// defined by the absence of a role, so a stripped account looks like a new
		// one rather than a departed one.
		const u = await seedUser(db);
		await executeExit(u.id, 'reason', null);

		expect(authentik.removeUserFromAuthentikGroup).toHaveBeenCalled();
		expect(authentik.setAuthentikUserActive).toHaveBeenCalledWith(42, false);
	});

	it('revokes sessions so the exit does not wait for expiry', async () => {
		const u = await seedUser(db);
		const now = new Date();
		await db.insert(schema.session).values({
			id: 's1',
			userId: u.id,
			token: 't1',
			expiresAt: new Date(now.getTime() + 86_400_000),
			createdAt: now,
			updatedAt: now
		});

		const result = await executeExit(u.id, 'reason', null);
		expect(result.sessionsRevoked).toBe(1);

		const left = await db.select().from(schema.session).where(eq(schema.session.userId, u.id));
		expect(left).toHaveLength(0);
	});

	it('drops them from the public roster', async () => {
		const u = await seedUser(db, { showOnWebsite: true });
		await executeExit(u.id, 'reason', null);

		const [after] = await db.select().from(schema.user).where(eq(schema.user.id, u.id));
		expect(after.showOnWebsite).toBe(false);
		expect(after.groups).toBe('[]');
	});

	it('records who decided and why', async () => {
		const actor = await seedUser(db);
		const u = await seedUser(db);
		await executeExit(u.id, 'Broke participation rules', actor.id);

		const events = await db
			.select()
			.from(schema.membershipEvents)
			.where(eq(schema.membershipEvents.userId, u.id));
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			toStatus: 'exited',
			reason: 'Broke participation rules',
			actorUserId: actor.id
		});
	});

	it('still exits when every external system fails', async () => {
		// The half that matters is local. An Authentik outage must not mean the
		// member keeps OS access while everyone believes they were removed.
		authentik.getAuthentikUserByEmail.mockRejectedValue(new Error('authentik down'));
		listmonk.unsubscribeFromNewsletter.mockResolvedValue(false);
		discord.removeDiscordMemberRole.mockResolvedValue(false);

		const u = await seedUser(db);
		const result = await executeExit(u.id, 'reason', null);

		expect(result.statusSet).toBe(true);
		expect(result.warnings.length).toBeGreaterThan(0);

		const [after] = await db.select().from(schema.user).where(eq(schema.user.id, u.id));
		expect(after.membershipStatus).toBe('exited');
	});

	it('reports each system that did not complete, rather than failing silently', async () => {
		listmonk.unsubscribeFromNewsletter.mockResolvedValue(false);
		const u = await seedUser(db);
		const result = await executeExit(u.id, 'reason', null);

		expect(result.newsletterUnsubscribed).toBe(false);
		expect(result.warnings.join(' ')).toContain('Newsletter');
	});

	it('is idempotent — re-running an exit does not break', async () => {
		const u = await seedUser(db);
		await executeExit(u.id, 'first', null);
		const second = await executeExit(u.id, 'second', null);

		expect(second.statusSet).toBe(true);
		const [after] = await db.select().from(schema.user).where(eq(schema.user.id, u.id));
		expect(after.membershipStatus).toBe('exited');
	});

	it('clears contact details and closes their contact requests both ways', async () => {
		const u = await seedUser(db, {
			contactMode: 'all',
			contactEmail: 'me@example.org',
			whatsapp: '+34600000000',
			telegram: 'someone',
			discordUsername: 'someone'
		});
		const other = await seedUser(db);
		const third = await seedUser(db);
		const now = new Date();
		const row = (requesterId: string, receiverId: string, status: string) => ({
			requesterId,
			receiverId,
			status,
			note: 'Hello',
			createdAt: now
		});
		await db
			.insert(schema.contactRequests)
			.values([
				row(u.id, other.id, 'open'),
				row(other.id, u.id, 'accepted'),
				row(third.id, u.id, 'declined'),
				row(other.id, third.id, 'open')
			]);

		await executeExit(u.id, 'Left', null);

		const after = await db.query.user.findFirst({ where: eq(schema.user.id, u.id) });
		expect(after).toMatchObject({
			contactMode: 'nobody',
			contactEmail: null,
			whatsapp: null,
			telegram: null,
			discordUsername: null
		});
		const rows = await db.select().from(schema.contactRequests);
		const status = (r: string, x: string) =>
			rows.find((q) => q.requesterId === r && q.receiverId === x)?.status;
		expect(status(u.id, other.id)).toBe('withdrawn');
		expect(status(other.id, u.id)).toBe('revoked');
		// Already closed, and other members' requests, are left alone.
		expect(status(third.id, u.id)).toBe('declined');
		expect(status(other.id, third.id)).toBe('open');
	});

	it('reports a missing user instead of throwing', async () => {
		const result = await executeExit('nobody', 'reason', null);
		expect(result.statusSet).toBe(false);
		expect(result.warnings).toContain('User not found');
	});
});

describe('balances', () => {
	it('zeroes ECO and XP with one adjustment sourced from the exit event, keeping history', async () => {
		const u = await seedUser(db);
		credit(u.id, { eco: 120, xp: 300, kind: 'grant', source: { type: 'test', id: u.id } });

		const result = await executeExit(u.id, 'Left', null);

		expect(result.balancesZeroed).toBe(true);
		const [after] = await db.select().from(schema.user).where(eq(schema.user.id, u.id));
		expect(after).toMatchObject({ eco: 0, xp: 0 });
		const [event] = await db
			.select()
			.from(schema.membershipEvents)
			.where(eq(schema.membershipEvents.userId, u.id));
		const rows = await db
			.select()
			.from(schema.ledgerEntries)
			.where(eq(schema.ledgerEntries.userId, u.id));
		expect(rows).toHaveLength(2);
		expect(rows).toContainEqual(
			expect.objectContaining({
				kind: 'adjustment',
				eco: -120,
				xp: -300,
				sourceType: 'membership_event',
				sourceId: event.id
			})
		);
	});

	it('no longer touches Offcoin to clear anything', async () => {
		const u = await seedUser(db, { discordUserId: '1' });
		await executeExit(u.id, 'Left', null);

		expect(offcoin.withMemberAlias).not.toHaveBeenCalled();
	});
});

describe('Discord', () => {
	it('falls back to the Offcoin alias for members with no stored Discord id', async () => {
		const u = await seedUser(db);
		await executeExit(u.id, 'Left', null);

		expect(discord.removeDiscordMemberRole).toHaveBeenCalledWith('12345');
	});

	it('prefers the stored Discord id, and clears it once the role is gone', async () => {
		const u = await seedUser(db, { discordUserId: '777', discordConnectedAt: new Date() });
		await executeExit(u.id, 'Left', null);

		expect(discord.removeDiscordMemberRole).toHaveBeenCalledWith('777');
		const [after] = await db.select().from(schema.user).where(eq(schema.user.id, u.id));
		expect(after.discordUserId).toBeNull();
		expect(after.discordConnectedAt).toBeNull();
	});

	it('keeps the stored Discord id when removal fails, so it can be retried', async () => {
		discord.removeDiscordMemberRole.mockResolvedValue(false);
		const u = await seedUser(db, { discordUserId: '888' });
		await executeExit(u.id, 'Left', null);

		const [after] = await db.select().from(schema.user).where(eq(schema.user.id, u.id));
		expect(after.discordUserId).toBe('888');
	});
});
