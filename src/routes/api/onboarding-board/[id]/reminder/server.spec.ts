/**
 * "Check before acting": two stewards can have the same member open. The
 * reminder and buddy-call endpoints take the value the client last saw and
 * refuse with 409 (who, when) when someone else already did it, instead of
 * sending the member a second email.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb, seedUser } from '$lib/server/test/fixture';
import { eq } from 'drizzle-orm';
import * as schema from '$lib/server/db/schema';

const { db, client } = createTestDb();
client.exec(`
CREATE TABLE member_onboarding (
  id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT,
  user_id TEXT,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  reminder_sent_at INTEGER,
  reminder_sent_by TEXT,
  buddy_call_invited_at INTEGER,
  buddy_call_invited_by TEXT,
  buddy_call_at INTEGER,
  buddy_call_with TEXT,
  buddy_call_skipped_at INTEGER,
  buddy_call_skipped_by TEXT,
  dormant_at INTEGER,
  dormant_by TEXT,
  standby_at INTEGER,
  standby_by TEXT,
  standby_until INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE member_onboarding_events (
  id TEXT PRIMARY KEY NOT NULL,
  onboarding_id TEXT NOT NULL,
  type TEXT NOT NULL,
  detail TEXT,
  actor_user_id TEXT,
  created_at INTEGER NOT NULL
);
`);

const sendEmail = vi.fn();
vi.mock('$lib/server/db', () => ({ db }));
vi.mock('$lib/email', () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
vi.mock('$lib/server/logger', () => {
	const l = { info: vi.fn(), error: vi.fn(), warn: vi.fn() };
	return { apiLogger: l, emailLogger: l, onboardingLogger: l };
});

const { POST: remind } = await import('./+server');
const { POST: invite } = await import('../buddy-call/invite/+server');

const STEWARD_GROUPS = JSON.stringify(['EcoHubs Member', 'EcoHubs Steward']);

async function call(
	handler: unknown,
	id: string,
	userId: string,
	body: Record<string, unknown>
): Promise<{ status: number; data: Record<string, unknown> }> {
	try {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const res: Response = await (handler as any)({
			params: { id },
			locals: { user: { id: userId, groups: STEWARD_GROUPS } },
			request: new Request('http://os.test', { method: 'POST', body: JSON.stringify(body) })
		});
		return { status: res.status, data: await res.json() };
	} catch (e) {
		// SvelteKit's error() throws an HttpError.
		const err = e as { status?: number; body?: Record<string, unknown> };
		if (typeof err.status === 'number') return { status: err.status, data: err.body ?? {} };
		throw e;
	}
}

let seq = 0;
async function seedCard(over: Partial<typeof schema.memberOnboarding.$inferInsert> = {}) {
	seq++;
	const [row] = await db
		.insert(schema.memberOnboarding)
		.values({ id: `onb${seq}`, email: `new${seq}@example.com`, fullName: `New ${seq}`, ...over })
		.returning();
	return row;
}

async function readCard(id: string) {
	const [row] = await db
		.select()
		.from(schema.memberOnboarding)
		.where(eq(schema.memberOnboarding.id, id));
	return row;
}

const SEND = { mode: 'send', subject: 'Hello', body: 'Come in' };

beforeEach(() => {
	sendEmail.mockReset();
	sendEmail.mockResolvedValue(undefined);
});

describe('POST /api/onboarding-board/[id]/reminder', () => {
	it('sends when nobody has sent one yet', async () => {
		const me = await seedUser(db);
		const card = await seedCard();

		const res = await call(remind, card.id, me.id, { ...SEND, expectedReminderSentAt: null });

		expect(res.status).toBe(200);
		expect(sendEmail).toHaveBeenCalledOnce();
		expect((await readCard(card.id)).reminderSentBy).toBe(me.id);
	});

	it('refuses with who and when if another steward already sent it', async () => {
		const other = await seedUser(db, { name: 'Ana Formal', displayName: 'Ana' });
		const me = await seedUser(db);
		const sentAt = new Date('2026-12-08T10:00:00Z');
		const card = await seedCard({ reminderSentAt: sentAt, reminderSentBy: other.id });

		const res = await call(remind, card.id, me.id, { ...SEND, expectedReminderSentAt: null });

		expect(res.status).toBe(409);
		expect(res.data.message).toBe('Already done by Ana on Dec 8, 2026.');
		expect(res.data.by).toBe('Ana');
		expect(res.data.at).toBe(sentAt.toISOString());
		expect(sendEmail).not.toHaveBeenCalled();
		const after = await readCard(card.id);
		expect(after.reminderSentBy).toBe(other.id);
		expect(after.reminderSentAt?.getTime()).toBe(sentAt.getTime());
	});

	it('lets a steward deliberately send another one when nothing moved', async () => {
		const other = await seedUser(db);
		const me = await seedUser(db);
		const sentAt = new Date('2026-12-08T10:00:00Z');
		const card = await seedCard({ reminderSentAt: sentAt, reminderSentBy: other.id });

		const res = await call(remind, card.id, me.id, {
			...SEND,
			expectedReminderSentAt: sentAt.toISOString()
		});

		expect(res.status).toBe(200);
		expect((await readCard(card.id)).reminderSentBy).toBe(me.id);
	});

	it('behaves as before when the client sends no expected value', async () => {
		const other = await seedUser(db);
		const me = await seedUser(db);
		const card = await seedCard({ reminderSentAt: new Date(), reminderSentBy: other.id });

		const res = await call(remind, card.id, me.id, SEND);

		expect(res.status).toBe(200);
		expect(sendEmail).toHaveBeenCalledOnce();
		expect((await readCard(card.id)).reminderSentBy).toBe(me.id);
	});

	it('puts the old value back if the email fails to go out', async () => {
		const me = await seedUser(db);
		const card = await seedCard();
		sendEmail.mockRejectedValueOnce(new Error('SMTP down'));

		const res = await call(remind, card.id, me.id, { ...SEND, expectedReminderSentAt: null });

		expect(res.status).toBe(500);
		const after = await readCard(card.id);
		expect(after.reminderSentAt).toBeNull();
		expect(after.reminderSentBy).toBeNull();
	});
});

describe('POST /api/onboarding-board/[id]/buddy-call/invite', () => {
	it('refuses with who and when if another steward already invited them', async () => {
		const other = await seedUser(db, { name: 'Jo' });
		const me = await seedUser(db);
		const invitedAt = new Date('2026-12-09T08:30:00Z');
		const card = await seedCard({ buddyCallInvitedAt: invitedAt, buddyCallInvitedBy: other.id });

		const res = await call(invite, card.id, me.id, {
			mode: 'mark',
			expectedBuddyCallInvitedAt: null
		});

		expect(res.status).toBe(409);
		expect(res.data.message).toBe('Already done by Jo on Dec 9, 2026.');
		expect((await readCard(card.id)).buddyCallInvitedBy).toBe(other.id);
	});

	it('records the invite when the expected value matches', async () => {
		const me = await seedUser(db);
		const card = await seedCard();

		const res = await call(invite, card.id, me.id, { ...SEND, expectedBuddyCallInvitedAt: null });

		expect(res.status).toBe(200);
		expect(sendEmail).toHaveBeenCalledOnce();
		expect((await readCard(card.id)).buddyCallInvitedBy).toBe(me.id);
	});
});
