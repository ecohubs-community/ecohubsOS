/**
 * Discord posts for the task board: one when a task is posted (one for a
 * task with steps) and one when a task is finished. They go to the news
 * channel like grants and votes. A failed post is logged and never fails the
 * action that caused it; `sendDiscordMessage` sends every message with
 * `allowed_mentions: { parse: [] }`, so a title cannot ping anyone.
 */

import { db } from '$lib/server/db';
import { taskGroups, tasks, user as userTable } from '$lib/server/db/schema';
import { asc, eq } from 'drizzle-orm';
import { sendDiscordMessage } from '$lib/server/discord';
import { appUrl } from '$lib/server/contact-emails';
import { getSize, type TaskSize } from '$lib/tasks/sizes';
import { taskPayout } from '$lib/tasks/payout';
import { boostTotal, shownBoosts } from '$lib/server/tasks/boosts';
import type { Created } from '$lib/server/tasks/service';

/** Keep Discord from reading a title as formatting. */
export function plain(text: string): string {
	return text
		.replace(/([\\*_~`|>#[\]()])/g, '\\$1')
		.replace(/\s+/g, ' ')
		.trim();
}

export function newTaskMessage(input: {
	title: string;
	size: TaskSize;
	eco: number;
	url: string;
	steps?: number;
	bonus?: number;
}): string {
	if (input.steps) {
		return [
			`🧩 New task with ${input.steps} steps: **${plain(input.title)}**`,
			`${input.eco} ECO in all, +${input.bonus ?? 0} when every step is done · ${input.url}`
		].join('\n');
	}
	return [
		`🧩 New task: **${plain(input.title)}**`,
		`${getSize(input.size).label} · ${input.eco} ECO · ${input.url}`
	].join('\n');
}

export function finishedMessage(input: {
	title: string;
	doer: string;
	eco: number;
	url: string;
}): string {
	return `✅ **${plain(input.doer)}** finished **${plain(input.title)}** and earned ${input.eco} ECO · ${input.url}`;
}

export async function announceNew(created: Created): Promise<void> {
	const first = created.taskIds[0];
	if (!first) return;
	const url = `${appUrl()}/tasks/${first}`;
	if (created.groupId) {
		const group = await db.query.taskGroups.findFirst({
			where: eq(taskGroups.id, created.groupId)
		});
		const steps = await db
			.select({ rewardEco: tasks.rewardEco, size: tasks.size })
			.from(tasks)
			.where(eq(tasks.groupId, created.groupId))
			.orderBy(asc(tasks.stepIndex));
		if (!group) return;
		await sendDiscordMessage({
			content: newTaskMessage({
				title: group.title,
				size: steps[0]?.size as TaskSize,
				eco: steps.reduce((s, t) => s + t.rewardEco, 0),
				url,
				steps: steps.length,
				bonus: group.bonusEco
			})
		});
		return;
	}
	const task = await db.query.tasks.findFirst({ where: eq(tasks.id, first) });
	if (!task) return;
	await sendDiscordMessage({
		content: newTaskMessage({
			title: task.title,
			size: task.size as TaskSize,
			eco: task.rewardEco,
			url
		})
	});
}

export async function announceFinished(taskId: string): Promise<void> {
	const task = await db.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
	if (!task || task.state !== 'done') return;
	const doer = task.assigneeId
		? await db.query.user.findFirst({ where: eq(userTable.id, task.assigneeId) })
		: null;
	const pay = taskPayout({
		base: task.rewardEco,
		bonusEarned: task.bonusEarned,
		wentOverdue: task.wentOverdue,
		boosts: [boostTotal(shownBoosts([task]).get(task.id) ?? [])]
	});
	await sendDiscordMessage({
		content: finishedMessage({
			title: task.title,
			doer: doer?.displayName?.trim() || doer?.name || 'Someone',
			eco: pay.eco,
			url: `${appUrl()}/tasks/${task.id}`
		})
	});
}
