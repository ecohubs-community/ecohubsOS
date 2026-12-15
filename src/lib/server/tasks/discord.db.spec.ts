/** The "finished" post against the real schema. Discord is a spy; nothing is sent. */
import { describe, expect, it, vi } from 'vitest';
import { createTestDb, seedTask, seedUser } from '../test/fixture';
import * as schema from '../db/schema';

const { db } = createTestDb();
vi.mock('$lib/server/db', () => ({ db }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
const send = vi.hoisted(() =>
	vi.fn<(message: { content: string }) => Promise<boolean>>(async () => true)
);
vi.mock('$lib/server/discord', () => ({ sendDiscordMessage: send }));

const { announceFinished } = await import('./discord');

describe('announceFinished', () => {
	it('counts the boosts that were paid, not one that went back', async () => {
		const jonas = await seedUser(db, { name: 'Jonas' });
		const t = await seedTask(db, {
			creatorId: jonas.id,
			title: 'Plan the stay',
			state: 'done',
			assigneeId: jonas.id,
			bonusEarned: true,
			completedAt: new Date()
		});
		const boost = (eco: number, over: object) => ({ taskId: t.id, eco, ...over });
		db.insert(schema.taskBoosts)
			.values([
				boost(25, { paidAt: new Date() }),
				boost(50, { paidAt: new Date() }),
				boost(100, { refundedAt: new Date() })
			])
			.run();
		await announceFinished(t.id);
		expect(send.mock.calls[0][0].content).toContain('earned 200 ECO');
	});
});
