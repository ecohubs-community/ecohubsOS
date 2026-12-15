/**
 * Thank-yous: sending one, hiding one, and every list they show in.
 *
 * Sending is one synchronous transaction: the sender's status, the recipient,
 * the task, what was given in the last 24 hours, the row and both ledger rows.
 * Two requests at once are therefore read one after the other, and can pass
 * neither the daily limit nor the balance together. Thanks never carry XP.
 *
 * Refusals are `TaskError`s, which the route helper in `tasks/http.ts` turns
 * into a response with their message.
 */

import { db } from '$lib/server/db';
import { tasks, thanks, user as userTable, type Thanks } from '$lib/server/db/schema';
import { alias } from 'drizzle-orm/sqlite-core';
import { and, count, countDistinct, desc, eq, gt, gte, inArray, isNull, sql } from 'drizzle-orm';
import { creditTx, InsufficientBalanceError, spendTx, type LedgerTx } from '$lib/server/ledger';
import { factsFor, loadViewer, TaskError } from '$lib/server/tasks/service';
import { plain } from '$lib/server/tasks/discord';
import { sendDiscordMessage } from '$lib/server/discord';
import { appUrl } from '$lib/server/contact-emails';
import { shownName } from '$lib/server/directory';
import { KEY_REUSED, requestKey } from '$lib/server/request-key';
import { apiLogger } from '$lib/server/logger';
import { availableActions } from '$lib/tasks/actions';
import { FORMER_MEMBER } from '$lib/members';
import { can, POLICY } from '$lib/policy';
import { validateThanks, type GivingLimits, type ThanksView } from '$lib/thanks';

const DAY_MS = 86_400_000;

/** What the daily limit still lets this member give, over the last 24 hours. */
function leftToday(tx: LedgerTx | typeof db, userId: string, now: Date): number {
	const row = tx
		.select({ eco: sql<number>`coalesce(sum(${thanks.eco}), 0)` })
		.from(thanks)
		.where(
			and(
				eq(thanks.fromUserId, userId),
				gt(thanks.createdAt, new Date(now.getTime() - DAY_MS)),
				gt(thanks.eco, 0)
			)
		)
		.get();
	return Math.max(0, POLICY.thanks.maxEcoPerDay - (row?.eco ?? 0));
}

export function givingLimits(userId: string, now: Date = new Date()): GivingLimits {
	const row = db
		.select({ eco: userTable.eco })
		.from(userTable)
		.where(eq(userTable.id, userId))
		.get();
	return { eco: row?.eco ?? 0, leftToday: leftToday(db, userId, now) };
}

/**
 * Send a thank-you. `raw.key` makes a repeated request harmless: it returns
 * the first one, moves nothing and posts nothing.
 */
export function sendThanks(
	fromId: string,
	raw: Record<string, unknown>,
	now: Date = new Date()
): { id: string } {
	const { value, error } = validateThanks(raw);
	if (!value) throw new TaskError(400, error ?? 'Check what you sent.');
	const id = requestKey(raw.key);

	const { row, repeated } = db.transaction((tx): { row: Thanks; repeated: boolean } => {
		const viewer = loadViewer(tx, fromId);
		const may = can('eco.spend', viewer);
		if (!may.allowed) throw new TaskError(403, may.message);

		const before = tx.select().from(thanks).where(eq(thanks.id, id)).get();
		if (before) {
			const same =
				before.fromUserId === fromId &&
				before.toUserId === value.toUserId &&
				before.taskId === value.taskId &&
				before.eco === value.eco &&
				before.note === value.note;
			if (!same) throw new TaskError(409, KEY_REUSED);
			return { row: before, repeated: true };
		}

		if (value.toUserId === fromId) throw new TaskError(400, "You can't thank yourself.");
		const people = tx
			.select({
				id: userTable.id,
				name: userTable.name,
				displayName: userTable.displayName,
				status: userTable.membershipStatus
			})
			.from(userTable)
			.where(inArray(userTable.id, [fromId, value.toUserId]))
			.all();
		const from = people.find((p) => p.id === fromId);
		const to = people.find((p) => p.id === value.toUserId);
		if (!from || !to || to.status === 'exited')
			throw new TaskError(404, 'This person is not in EcoHubs any more.');

		if (value.taskId) {
			const task = tx.select().from(tasks).where(eq(tasks.id, value.taskId)).get();
			const ok =
				task?.assigneeId === to.id &&
				availableActions(factsFor(tx, task, fromId), viewer).actions.has('thank');
			if (!ok) throw new TaskError(409, 'You can only thank someone for a task they finished.');
		}

		const left = leftToday(tx, fromId, now);
		if (value.eco > left) {
			throw new TaskError(
				409,
				left > 0
					? `You can give ${POLICY.thanks.maxEcoPerDay} ECO a day as thanks, and ${left} of that is left today.`
					: `You already gave ${POLICY.thanks.maxEcoPerDay} ECO as thanks in the last day. A note on its own still works.`
			);
		}

		const [row] = tx
			.insert(thanks)
			.values({
				id,
				fromUserId: fromId,
				toUserId: to.id,
				eco: value.eco,
				note: value.note,
				taskId: value.taskId,
				createdAt: now
			})
			.returning()
			.all();
		if (value.eco > 0) {
			// The reason never quotes the note, so hiding a note hides all of it.
			const move = {
				eco: value.eco,
				kind: 'thanks' as const,
				source: { type: 'thanks', id },
				actorId: fromId,
				at: now
			};
			try {
				spendTx(tx, fromId, { ...move, reason: `Thanks to ${shownName(to)}` });
			} catch (err) {
				if (err instanceof InsufficientBalanceError) throw new TaskError(409, err.memberMessage);
				throw err;
			}
			creditTx(tx, to.id, { ...move, reason: `Thanks from ${shownName(from)}` });
		}
		return { row, repeated: false };
	});

	if (!repeated) {
		announceThanks(row.id).catch((err) =>
			apiLogger.warn({ err, thanksId: row.id }, 'Thanks Discord post failed')
		);
	}
	return { id: row.id };
}

/**
 * Hide a thank-you everywhere in the OS. The ECO stays where it went, and the
 * row keeps who hid it first and when. The Discord post is not touched.
 */
export function hideThanks(actorId: string, thanksId: string, now: Date = new Date()): void {
	const hidden = db.transaction((tx) => {
		const may = can('thanks.hide', loadViewer(tx, actorId));
		if (!may.allowed) throw new TaskError(403, may.message);
		const row = tx.select({ id: thanks.id }).from(thanks).where(eq(thanks.id, thanksId)).get();
		if (!row) throw new TaskError(404, 'This thank-you does not exist.');
		return tx
			.update(thanks)
			.set({ hiddenBy: actorId, hiddenAt: now })
			.where(and(eq(thanks.id, thanksId), isNull(thanks.hiddenAt)))
			.run().changes;
	});
	if (hidden > 0) apiLogger.info({ thanksId, actorId }, 'Thank-you hidden');
}

// ---------------------------------------------------------------------------
// Reading. Hidden ones are left out of every list and every count.
// ---------------------------------------------------------------------------

const sender = alias(userTable, 'sender');
const recipient = alias(userTable, 'recipient');

function thanksRows() {
	return db
		.select({
			id: thanks.id,
			note: thanks.note,
			eco: thanks.eco,
			createdAt: thanks.createdAt,
			fromName: sender.name,
			fromDisplay: sender.displayName,
			toId: thanks.toUserId,
			toName: recipient.name,
			toDisplay: recipient.displayName,
			taskId: tasks.id,
			taskTitle: tasks.title
		})
		.from(thanks)
		.leftJoin(sender, eq(sender.id, thanks.fromUserId))
		.leftJoin(recipient, eq(recipient.id, thanks.toUserId))
		.leftJoin(tasks, eq(tasks.id, thanks.taskId))
		.orderBy(desc(thanks.createdAt), desc(sql`${thanks}.rowid`))
		.$dynamic();
}

type ThanksRow = ReturnType<ReturnType<typeof thanksRows>['all']>[number];

function toView(r: ThanksRow): ThanksView {
	const name = (n: string | null, display: string | null) =>
		n === null ? FORMER_MEMBER : shownName({ name: n, displayName: display });
	return {
		id: r.id,
		from: name(r.fromName, r.fromDisplay),
		to: name(r.toName, r.toDisplay),
		note: r.note,
		eco: r.eco,
		task: r.taskId && r.taskTitle !== null ? { id: r.taskId, title: r.taskTitle } : null,
		createdAt: r.createdAt.toISOString()
	};
}

/** For Home: the latest few of the last two weeks. */
export function recentThanks(now: Date = new Date()): ThanksView[] {
	const since = new Date(now.getTime() - POLICY.thanks.homeDays * DAY_MS);
	return thanksRows()
		.where(and(isNull(thanks.hiddenAt), gte(thanks.createdAt, since)))
		.limit(POLICY.thanks.homeCount)
		.all()
		.map(toView);
}

/** For a profile: everything they were thanked for, newest first. */
export function thanksReceivedBy(userId: string): ThanksView[] {
	return thanksRows()
		.where(and(isNull(thanks.hiddenAt), eq(thanks.toUserId, userId)))
		.all()
		.map(toView);
}

export function countThanksReceived(userId: string): number {
	const row = db
		.select({ n: count() })
		.from(thanks)
		.where(and(isNull(thanks.hiddenAt), eq(thanks.toUserId, userId)))
		.get();
	return row?.n ?? 0;
}

/** How many people said thanks for each of these tasks. A deleted sender still counts. */
export function thankedByCounts(taskIds: string[]): Map<string, number> {
	if (taskIds.length === 0) return new Map();
	return new Map(
		db
			.select({
				taskId: thanks.taskId,
				n: countDistinct(sql`coalesce(${thanks.fromUserId}, ${thanks.id})`)
			})
			.from(thanks)
			.where(and(isNull(thanks.hiddenAt), inArray(thanks.taskId, taskIds)))
			.groupBy(thanks.taskId)
			.all()
			.flatMap((r) => (r.taskId ? [[r.taskId, r.n] as const] : []))
	);
}

// ---------------------------------------------------------------------------
// Discord
// ---------------------------------------------------------------------------

export function thanksMessage(input: {
	from: string;
	to: string;
	note: string;
	eco: number;
	task: string | null;
	url: string;
}): string {
	return [
		`💚 **${plain(input.from)}** thanked **${plain(input.to)}**${input.eco > 0 ? ` and added ${input.eco} ECO` : ''}`,
		`“${plain(input.note)}”`,
		input.task ? `For **${plain(input.task)}** · ${input.url}` : input.url
	].join('\n');
}

/** One post, in the channel the task posts use. Never fails the thank-you. */
export async function announceThanks(thanksId: string): Promise<void> {
	const row = thanksRows()
		.where(and(eq(thanks.id, thanksId), isNull(thanks.hiddenAt)))
		.get();
	if (!row) return;
	const view = toView(row);
	await sendDiscordMessage({
		content: thanksMessage({
			...view,
			task: view.task?.title ?? null,
			url: view.task ? `${appUrl()}/tasks/${view.task.id}` : `${appUrl()}/members/${row.toId}`
		})
	});
}
