/**
 * Thank-yous against the real schema: every assertion reads the rows, the
 * balances and the ledger as written. Discord is a spy; nothing is sent.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, seedTask, seedUser, withFailingInserts } from './test/fixture';
import * as schema from './db/schema';
import { ROLE_GROUPS } from '$lib/policy';

// A fresh database per test: Home reads every thank-you.
let current = createTestDb();
vi.mock('$lib/server/db', () => ({
	get db() {
		return current.db;
	}
}));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$lib/server/promotion', () => ({
	promoteIfEligible: vi.fn(async () => ({ kind: 'not_eligible' }))
}));
vi.mock('$lib/server/participation', () => ({ recordParticipation: vi.fn(async () => {}) }));
const send = vi.hoisted(() =>
	vi.fn<(message: { content: string }) => Promise<boolean>>(async () => true)
);
vi.mock('$lib/server/discord', () => ({ sendDiscordMessage: send }));
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('$lib/server/logger', () => ({ apiLogger: log }));

const svc = await import('./thanks');

const STEWARD = JSON.stringify([ROLE_GROUPS.member, ROLE_GROUPS.steward]);
const T0 = new Date('2026-12-14T10:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const after = (ms: number) => new Date(T0.getTime() + ms);
const KEY = '5d0c8a3e-7f65-4c6e-8f0b-6a2f9d1e4b77';

const db = () => current.db;
const rows = () => db().select().from(schema.thanks).all();
const ledger = () => db().select().from(schema.ledgerEntries).all();
const userRow = (id: string) =>
	db().select().from(schema.user).where(eq(schema.user.id, id)).get()!;
const refused = (status: number, message?: string | RegExp) =>
	expect.objectContaining({
		status,
		...(message ? { message: expect.stringMatching(message) } : {})
	});

async function pair(eco = 410) {
	const ana = await seedUser(db(), { name: 'Ana Pereira', eco, xp: 120 });
	const jonas = await seedUser(db(), { name: 'Jonas Keller', eco: 5, xp: 80 });
	const thank = (over: Record<string, unknown> = {}, now = T0) =>
		svc.sendThanks(ana.id, { toUserId: jonas.id, note: 'For the maps.', eco: 25, ...over }, now);
	return { ana, jonas, thank };
}

beforeEach(() => {
	current = createTestDb();
	send.mockClear();
	log.info.mockClear();
});

describe('sendThanks', () => {
	it('moves the ECO with two ledger rows that share one source, and no XP', async () => {
		const { ana, jonas, thank } = await pair();
		const { id } = thank();
		expect(userRow(ana.id)).toMatchObject({ eco: 385, xp: 120 });
		expect(userRow(jonas.id)).toMatchObject({ eco: 30, xp: 80 });
		const entries = ledger();
		expect(entries).toHaveLength(2);
		for (const e of entries)
			expect(e).toMatchObject({ kind: 'thanks', sourceType: 'thanks', sourceId: id, xp: 0 });
		expect(entries.map((e) => [e.userId, e.eco])).toEqual([
			[ana.id, -25],
			[jonas.id, 25]
		]);
		// Hiding the note has to be enough: the ledger must not repeat it.
		expect(entries.some((e) => e.reason?.includes('maps'))).toBe(false);
	});

	it('stores a note on its own without touching the ledger', async () => {
		const { ana, thank } = await pair(0);
		thank({ eco: 0, note: '  Thank you.  ' });
		expect(rows()[0]).toMatchObject({ eco: 0, note: 'Thank you.' });
		expect(ledger()).toHaveLength(0);
		expect(userRow(ana.id).eco).toBe(0);
	});

	it.each([
		[{ note: '' }],
		[{ note: '   ' }],
		[{ note: 42 }],
		[{ note: 'x'.repeat(281) }],
		[{ eco: 30 }],
		[{ eco: -25 }],
		[{ eco: '25' }],
		[{ eco: undefined }],
		[{ toUserId: '' }]
	])('refuses %j with 400', async (over) => {
		const { thank } = await pair();
		expect(() => thank(over)).toThrow(refused(400));
		expect(rows()).toHaveLength(0);
	});

	it('takes a note of exactly 280 characters', async () => {
		const { thank } = await pair();
		thank({ note: 'x'.repeat(280) });
		expect(rows()).toHaveLength(1);
	});

	it('refuses yourself, someone who left and someone unknown', async () => {
		const { ana, jonas, thank } = await pair();
		expect(() => thank({ toUserId: ana.id })).toThrow(refused(400, /yourself/));
		expect(() => thank({ toUserId: 'nobody' })).toThrow(refused(404));
		db()
			.update(schema.user)
			.set({ membershipStatus: 'exited' })
			.where(eq(schema.user.id, jonas.id))
			.run();
		expect(() => thank()).toThrow(refused(404));
		expect(rows()).toHaveLength(0);
		expect(userRow(ana.id).eco).toBe(410);
	});

	it('can thank someone on standby, who cannot thank back', async () => {
		const { ana, jonas, thank } = await pair();
		db()
			.update(schema.user)
			.set({ membershipStatus: 'standby' })
			.where(eq(schema.user.id, jonas.id))
			.run();
		thank();
		expect(userRow(jonas.id).eco).toBe(30);
		expect(() =>
			svc.sendThanks(jonas.id, { toUserId: ana.id, note: 'You too', eco: 0 }, T0)
		).toThrow(refused(403));
	});

	it('stops at 100 ECO in 24 hours, then lets more through', async () => {
		const { ana, thank } = await pair();
		thank({ eco: 50 });
		thank({ eco: 25 }, after(HOUR));
		expect(svc.givingLimits(ana.id, after(2 * HOUR))).toEqual({ eco: 335, leftToday: 25 });
		expect(() => thank({ eco: 50 }, after(2 * HOUR))).toThrow(refused(409, /25 of that is left/));
		thank({ eco: 25 }, after(3 * HOUR));
		expect(() => thank({ eco: 10 }, after(4 * HOUR))).toThrow(refused(409, /note on its own/));
		// A note without ECO is always possible.
		thank({ eco: 0 }, after(4 * HOUR));
		// The first 50 drop out of the last 24 hours.
		thank({ eco: 50 }, after(DAY + 1000));
		expect(() => thank({ eco: 10 }, after(DAY + 2000))).toThrow(refused(409));
	});

	it('refuses more than the balance and stores nothing', async () => {
		const { ana, jonas, thank } = await pair(10);
		expect(() => thank({ eco: 25 })).toThrow(refused(409, /You have 10 ECO/));
		expect(rows()).toHaveLength(0);
		expect(ledger()).toHaveLength(0);
		expect([userRow(ana.id).eco, userRow(jonas.id).eco]).toEqual([10, 5]);
	});

	it('leaves nothing behind when the ledger write fails', async () => {
		const { ana, thank } = await pair();
		await withFailingInserts(current.client, 'ledger_entries', async () => {
			expect(() => thank()).toThrow();
		});
		expect(rows()).toHaveLength(0);
		expect(userRow(ana.id).eco).toBe(410);
		expect(send).not.toHaveBeenCalled();
	});

	it('names a task only when they finished it', async () => {
		const { ana, jonas, thank } = await pair();
		const lea = await seedUser(db());
		const make = (over: Partial<Parameters<typeof seedTask>[1]>) =>
			seedTask(db(), { creatorId: ana.id, ...over });
		const open = await make({});
		const review = await make({ state: 'in_review', assigneeId: jonas.id });
		const leas = await make({ state: 'done', assigneeId: lea.id, completedAt: T0 });
		const done = await make({ state: 'done', assigneeId: jonas.id, completedAt: T0 });
		for (const id of [open.id, review.id, leas.id, 'nope'])
			expect(() => thank({ taskId: id })).toThrow(refused(409));
		thank({ taskId: done.id });
		expect(rows()).toEqual([expect.objectContaining({ taskId: done.id })]);
	});

	it('answers a repeated request without paying or posting again', async () => {
		const { ana, jonas, thank } = await pair();
		const first = thank({ key: KEY });
		await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
		expect(thank({ key: KEY }, after(HOUR))).toEqual(first);
		expect(() => thank({ key: KEY, note: 'Something else' })).toThrow(refused(409));
		expect(() => thank({ key: KEY, eco: 50 })).toThrow(refused(409));
		const t = await seedTask(db(), { creatorId: ana.id, state: 'done', assigneeId: jonas.id });
		expect(() => thank({ key: KEY, taskId: t.id })).toThrow(refused(409));
		await Promise.resolve();
		expect(rows()).toHaveLength(1);
		expect(userRow(ana.id).eco).toBe(385);
		expect(send).toHaveBeenCalledTimes(1);
	});
});

describe('the Discord post', () => {
	it('names both, quotes the note as plain text and links the task', async () => {
		const { ana, jonas, thank } = await pair();
		const t = await seedTask(db(), {
			creatorId: ana.id,
			title: 'Plan the *stay*',
			state: 'done',
			assigneeId: jonas.id
		});
		thank({ taskId: t.id, note: '**Great** work\n@everyone' });
		await vi.waitFor(() => expect(send).toHaveBeenCalled());
		const { content } = send.mock.calls[0][0];
		expect(content).toContain('**Ana Pereira** thanked **Jonas Keller** and added 25 ECO');
		expect(content).toContain('“\\*\\*Great\\*\\* work @everyone”');
		expect(content).toContain('For **Plan the \\*stay\\***');
		expect(content).toMatch(new RegExp(`/tasks/${t.id}$`));
	});

	it('leaves out an amount of 0 and links the profile', async () => {
		const { jonas, thank } = await pair();
		thank({ eco: 0 });
		await vi.waitFor(() => expect(send).toHaveBeenCalled());
		const { content } = send.mock.calls[0][0];
		expect(content).not.toContain('ECO');
		expect(content).toMatch(new RegExp(`/members/${jonas.id}$`));
	});
});

describe('where they show', () => {
	it('lists the latest five of two weeks on Home, all of them on the profile', async () => {
		const { jonas, thank } = await pair();
		thank({ eco: 0, note: 'Old' }, after(-15 * DAY));
		for (let i = 0; i < 6; i++) thank({ eco: 0, note: `Note ${i}` }, after(0));
		expect(svc.recentThanks(after(HOUR)).map((t) => t.note)).toEqual([
			'Note 5',
			'Note 4',
			'Note 3',
			'Note 2',
			'Note 1'
		]);
		expect(svc.recentThanks(after(HOUR))[0]).toMatchObject({
			from: 'Ana Pereira',
			to: 'Jonas Keller',
			task: null
		});
		expect(svc.thanksReceivedBy(jonas.id)).toHaveLength(7);
		expect(svc.countThanksReceived(jonas.id)).toBe(7);
	});

	it('keeps a thank-you whose sender is gone', async () => {
		const { ana, jonas, thank } = await pair();
		const t = await seedTask(db(), { creatorId: jonas.id, state: 'done', assigneeId: jonas.id });
		thank({ taskId: t.id });
		thank({ taskId: t.id });
		expect(svc.thankedByCounts([t.id]).get(t.id)).toBe(1);
		svc.hideThanks((await seedUser(db(), { groups: STEWARD })).id, rows()[1].id);
		db().delete(schema.user).where(eq(schema.user.id, ana.id)).run();
		expect(svc.thanksReceivedBy(jonas.id)[0].from).toBe('A former member');
		expect(svc.thankedByCounts([t.id]).get(t.id)).toBe(1);
	});
});

describe('hideThanks', () => {
	it('takes it off every list and count, records who, and leaves the ECO', async () => {
		const { jonas, thank } = await pair();
		const s = await seedUser(db(), { groups: STEWARD });
		const s2 = await seedUser(db(), { groups: STEWARD });
		const { id } = thank();
		svc.hideThanks(s.id, id, after(HOUR));
		expect(svc.recentThanks(after(HOUR))).toEqual([]);
		expect(svc.thanksReceivedBy(jonas.id)).toEqual([]);
		expect(svc.countThanksReceived(jonas.id)).toBe(0);
		expect(userRow(jonas.id).eco).toBe(30);

		svc.hideThanks(s2.id, id, after(2 * HOUR));
		expect(rows()[0]).toMatchObject({ hiddenBy: s.id, hiddenAt: after(HOUR) });
		expect(log.info).toHaveBeenCalledExactlyOnceWith(
			{ thanksId: id, actorId: s.id },
			'Thank-you hidden'
		);
	});

	it('still counts toward the daily limit', async () => {
		const { ana, thank } = await pair();
		const s = await seedUser(db(), { groups: STEWARD });
		svc.hideThanks(s.id, thank({ eco: 50 }).id, T0);
		expect(svc.givingLimits(ana.id, T0).leftToday).toBe(50);
	});

	it('is for stewards', async () => {
		const { ana, thank } = await pair();
		const { id } = thank();
		expect(() => svc.hideThanks(ana.id, id)).toThrow(refused(403));
		const s = await seedUser(db(), { groups: STEWARD });
		expect(() => svc.hideThanks(s.id, 'nope')).toThrow(refused(404));
		expect(rows()[0].hiddenAt).toBeNull();
	});
});
