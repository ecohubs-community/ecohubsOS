/**
 * The action box as a table: which case a viewer is in, and its words.
 *
 * Isomorphic and pure, so every case is a unit test rather than a browser
 * check. `ActionBox.svelte` only lays out what this returns. The copy is the
 * design canvas's, with the numbers worked out from the task.
 */

import { firstName as givenName } from '$lib/members';
import { POLICY } from '$lib/policy';
import { getSize } from '$lib/tasks/sizes';
import { onTimeExtra, penaltyFor, settledPayout, taskPayout } from '$lib/tasks/payout';
import type { TaskAction } from '$lib/tasks/actions';
import type { TaskDetail, ViewerSummary } from '$lib/tasks/view';
import { xpForLevel } from '$lib/utils/balances.utils';
import {
	AUDIENCE_LABEL,
	ago,
	countWord,
	dayName,
	joinAnd,
	longDate,
	overdueBy,
	remaining,
	shortDate,
	timeLeft,
	thankedBy,
	waitsForLabel,
	when,
	type Tag
} from '$lib/tasks/words';

export type SituationKind =
	| 'free'
	| 'notYet'
	| 'forRole'
	| 'waiting'
	| 'full'
	| 'mine'
	| 'mineLate'
	| 'askedToHandOver'
	| 'othersLate'
	| 'lateTrial'
	| 'youAsked'
	| 'others'
	| 'review'
	| 'inReview'
	| 'reviewedMine'
	| 'waitingMine'
	| 'changes'
	| 'done'
	| 'cancelled'
	| 'archived'
	| 'closed';

/** A button that runs an action, or a link. */
export type BoxButton =
	| { kind: 'action'; action: TaskAction; label: string }
	| { kind: 'link'; href: string; label: string };

export interface PaidRow {
	label: string;
	value: string;
}

export interface Situation {
	kind: SituationKind;
	tag: Tag | null;
	headline: string;
	line: string;
	/** A reviewer's note, shown as a quote. */
	quote: string | null;
	primary: BoxButton | null;
	secondary: BoxButton | null;
	/** Small print under the buttons. */
	under: string | null;
	/** Behind "More": an action with the line that explains its cost. */
	more: { action: TaskAction; label: string; line: string } | null;
	/** The done box's list of what was paid. */
	paid: { rows: PaidRow[]; to: string; total: string } | null;
}

/** Steward (or creator) actions, shown as one line of links under the box. */
export const STEWARD_LINE_ACTIONS = [
	'edit',
	'release',
	'reopen',
	'approve_anyway',
	'cancel',
	'archive'
] as const satisfies readonly TaskAction[];

export const STEWARD_LINE_LABEL: Record<(typeof STEWARD_LINE_ACTIONS)[number], string> = {
	edit: 'Edit',
	release: 'Release',
	reopen: 'Reopen',
	approve_anyway: 'Approve anyway',
	cancel: 'Cancel',
	archive: 'Archive'
};

function blank(kind: SituationKind, headline: string, line: string): Situation {
	return {
		kind,
		tag: null,
		headline,
		line,
		quote: null,
		primary: null,
		secondary: null,
		under: null,
		more: null,
		paid: null
	};
}

function act(action: TaskAction, label: string): BoxButton {
	return { kind: 'action', action, label };
}

function link(href: string, label: string): BoxButton {
	return { kind: 'link', href, label };
}

/** "Two Easy tasks, or one Medium, gets you there." */
export function levelHint(xp: number, level: number): string {
	const need = xpForLevel(level) - xp;
	if (need <= 0) return '';
	const easy = Math.ceil(need / getSize('easy').xp);
	const medium = Math.ceil(need / getSize('medium').xp);
	if (easy === medium)
		return `${countWord(easy)} Easy ${easy === 1 ? 'task gets' : 'tasks get'} you there.`;
	return `${countWord(easy)} Easy ${easy === 1 ? 'task' : 'tasks'}, or ${countWord(medium).toLowerCase()} Medium, gets you there.`;
}

function audienceLevel(task: TaskDetail): number {
	return task.whoCanTake === 'some_experience'
		? POLICY.levels.someExperience
		: POLICY.levels.experienced;
}

function firstName(name: string | undefined | null): string {
	return name?.trim() || 'Someone';
}

export function situationFor(
	task: TaskDetail,
	viewer: ViewerSummary,
	now: Date = new Date()
): Situation {
	const has = (a: TaskAction) => task.actions.includes(a);
	const isAssignee = task.assignee?.id != null && task.assignee.id === viewer.id;
	const assignee = firstName(task.assignee?.name);
	const base = task.rewardEco;
	const extra = onTimeExtra(base);
	const penalty = penaltyFor(base);
	const { daysToFinish, keepDays, takeoverAnswerHours, releaseGraceHours } = POLICY.tasks;
	const bonusStillPossible = !task.wentOverdue && task.submittedAt === null;

	switch (task.state) {
		case 'open': {
			if (has('take')) {
				const by = new Date(now.getTime() + daysToFinish * 86_400_000);
				const s = blank(
					'free',
					'Up for it?',
					`You get ${daysToFinish} days. Finish by ${longDate(by)} and you get ${extra} ECO more.`
				);
				s.tag = { label: 'Free to take', tone: 'dark' };
				s.primary = act('take', "I'll do it");
				return s;
			}
			if (task.blocked === 'waiting' || task.waitsFor.length > 0) {
				const s = blank(
					'waiting',
					'Not yet',
					`This step can start once ${task.waitsFor.length === 1 ? `step ${task.waitsFor[0]} is` : `steps ${task.waitsFor.join(' and ')} are`} finished.`
				);
				s.tag = { label: waitsForLabel(task.waitsFor), tone: 'grey' };
				s.secondary = link('/tasks', 'Find a task for you');
				return s;
			}
			if (task.blocked === 'level') {
				const need = audienceLevel(task);
				const s = blank(
					'notYet',
					`This one is for Level ${need} and up`,
					`You're Level ${viewer.level}. ${levelHint(viewer.xp, need)}`.trim()
				);
				s.tag = { label: AUDIENCE_LABEL[task.whoCanTake], tone: 'grey' };
				s.secondary = link('/tasks', 'Find a task for you');
				return s;
			}
			if (task.blocked === 'role') {
				const who = task.whoCanTake === 'admin' ? 'admins' : 'stewards';
				const s = blank(
					'forRole',
					`This one is for ${who}`,
					`Only ${who} can take it. There are other tasks for you.`
				);
				s.tag = { label: AUDIENCE_LABEL[task.whoCanTake], tone: 'grey' };
				s.secondary = link('/tasks', 'Find a task for you');
				return s;
			}
			if (task.blocked === 'full') {
				const s = blank(
					'full',
					`You're already doing ${POLICY.tasks.maxInProgress} tasks`,
					'Finish one or give one back, and this one is yours to take.'
				);
				s.secondary = link('/tasks?tab=mine', 'See your tasks');
				return s;
			}
			const s = blank('closed', 'Free to take', 'Nobody is on this one yet.');
			s.tag = { label: 'Free to take', tone: 'dark' };
			return s;
		}

		case 'taken':
		case 'changes_requested': {
			if (isAssignee && task.state === 'changes_requested') {
				const review = latestChangesReview(task);
				const s = blank(
					'changes',
					`${firstName(review?.reviewer?.name)} asked for a few changes`,
					`You have ${remaining(task.dueAt, now)}.` +
						(task.bonusEarned
							? ` You finished on time the first time, so the extra ${extra} ECO stays yours.`
							: '')
				);
				s.tag = { label: 'Needs a few changes', tone: 'amber' };
				s.quote = review?.note ?? null;
				s.primary = act('submit', 'Send it again');
				s.more = giveBackFree(task);
				return s;
			}
			if (isAssignee) {
				const s = blank(
					'mine',
					timeLeft(task.dueAt, now),
					task.dueAt
						? bonusStillPossible
							? `Finish by ${longDate(task.dueAt)} for ${extra} ECO more.`
							: `Finish by ${longDate(task.dueAt)}.`
						: ''
				);
				s.tag = { label: "You're on it", tone: 'green' };
				s.primary = act('submit', "I'm done, here's what I did");
				s.more = giveBackFree(task);
				return s;
			}
			const s = blank(
				'others',
				`${assignee} is on it`,
				task.takenAt
					? `${assignee} took it on ${dayName(task.takenAt, now)} and has ${remaining(task.dueAt, now)} left.`
					: `${assignee} is working on it.`
			);
			s.tag =
				task.state === 'changes_requested'
					? { label: 'Needs a few changes', tone: 'amber' }
					: { label: 'Someone is on it', tone: 'grey' };
			return s;
		}

		case 'overdue': {
			const late = taskPayout({ base, bonusEarned: task.bonusEarned, wentOverdue: true });
			const tag: Tag = { label: overdueBy(task.dueAt, now), tone: 'amber' };
			if (isAssignee && task.takeoverBy) {
				const requester = firstName(task.takeoverBy.name);
				const deadline = task.takeoverRequestedAt
					? when(
							new Date(Date.parse(task.takeoverRequestedAt) + takeoverAnswerHours * 3_600_000),
							now
						)
					: 'soon';
				const s = blank(
					'askedToHandOver',
					`${requester} asked to take over`,
					`Answer by ${deadline}. If you don't, it moves to ${requester} and ${penalty} ECO comes off your balance.`
				);
				s.tag = tag;
				s.primary = act('keep', `Keep it for ${keepDays} more days`);
				s.secondary = act('hand_over', `Hand it over to ${requester}`);
				s.under = 'Handing it over costs you nothing.';
				s.more = {
					action: 'submit',
					label: "I'm done, here's what I did",
					line: 'Send in your work now, and nobody takes it over.'
				};
				return s;
			}
			if (isAssignee) {
				const release = task.dueAt
					? when(new Date(Date.parse(task.dueAt) + releaseGraceHours * 3_600_000), now)
					: 'soon';
				const s = blank(
					'mineLate',
					'This is running late',
					`The reward is now ${late.taskEco} ECO. If nothing comes in by ${release}, it goes back to the list and ${penalty} ECO comes off your balance.`
				);
				s.tag = tag;
				s.primary = act('submit', "I'm done, here's what I did");
				s.more = {
					action: 'give_back',
					label: "I can't finish it",
					line: `Give it back now. Because it is overdue, ${penalty} ECO comes off your balance.`
				};
				return s;
			}
			const tookIt = task.takenAt ? `${assignee} took this ${ago(task.takenAt, now)}.` : '';
			if (task.takeoverBy?.id === viewer.id) {
				const deadline = task.takeoverRequestedAt
					? when(
							new Date(Date.parse(task.takeoverRequestedAt) + takeoverAnswerHours * 3_600_000),
							now
						)
					: 'soon';
				const s = blank(
					'youAsked',
					'You asked to take over',
					`${assignee} has until ${deadline} to answer. If there's no answer, it's yours with ${daysToFinish} days.`
				);
				s.tag = tag;
				return s;
			}
			if (has('request_takeover')) {
				const s = blank(
					'othersLate',
					`${assignee} is running late`,
					`${tookIt} You can offer to finish it.`.trim()
				);
				s.tag = tag;
				s.primary = act('request_takeover', 'Can I take over?');
				s.under = `${assignee} gets ${takeoverAnswerHours} hours to answer, and can keep it for ${keepDays} more days.`;
				return s;
			}
			const s = blank('othersLate', `${assignee} is running late`, tookIt);
			s.tag = tag;
			if (task.takeoverBy) {
				s.line = `${tookIt} ${firstName(task.takeoverBy.name)} has offered to finish it.`.trim();
			} else if (task.blocked === 'trial_late') {
				s.kind = 'lateTrial';
				s.under =
					'Members can offer to take over a late task. Finish one task of your own and you are a Member.';
			} else if (task.blocked === 'full') {
				s.under = `You're already doing ${POLICY.tasks.maxInProgress} tasks. Finish one to offer help here.`;
			} else if (task.blocked === 'level') {
				s.under = `Offering to take over opens at Level ${POLICY.levels.takeover}.`;
			}
			return s;
		}

		case 'in_review': {
			const proof = task.proofs[task.proofs.length - 1];
			if (has('approve')) {
				const sent = proof
					? `${assignee} sent this in on ${dayName(proof.createdAt, now)}, ${proof.onTime ? 'on time' : 'late'}. `
					: '';
				const s = blank(
					'review',
					'Does it do what “Done when” says?',
					`${sent}Read what ${assignee} did, then say what you think.`
				);
				s.tag = { label: 'Waiting for a check', tone: 'grey' };
				s.primary = act('approve', 'Looks good');
				s.secondary = act('request_changes', 'Ask for changes');
				s.under = `Asking for changes gives ${assignee} ${daysToFinish} more days.`;
				return s;
			}
			const approvedIt =
				proof != null &&
				task.reviews.some(
					(r) => r.proofId === proof.id && r.reviewer?.id === viewer.id && r.decision === 'approve'
				);
			if (approvedIt) {
				const s = blank(
					'reviewedMine',
					'You said it looks good',
					'This one needs one more check before it is done.'
				);
				s.tag = { label: 'Waiting for a check', tone: 'grey' };
				return s;
			}
			if (isAssignee) {
				const s = blank(
					'waitingMine',
					'Sent. Now someone checks it',
					`Someone at Level ${POLICY.levels.review} or a steward looks at it, usually within ${POLICY.tasks.reviewUrgentDays} days.` +
						(task.bonusEarned ? ` You finished on time, so the extra ${extra} ECO is yours.` : '')
				);
				s.tag = { label: 'Waiting for a check', tone: 'grey' };
				return s;
			}
			const s = blank(
				'inReview',
				`${assignee} sent this in`,
				`Someone at Level ${POLICY.levels.review} or a steward checks it.`
			);
			s.tag = { label: 'Waiting for a check', tone: 'grey' };
			return s;
		}

		case 'done': {
			const pay = settledPayout(task.approval?.paidEco, {
				base,
				bonusEarned: task.bonusEarned,
				wentOverdue: task.wentOverdue,
				boosts: task.boosters.map((b) => b.eco)
			});
			const checker = task.approval?.reviewer?.name
				? firstName(task.approval.reviewer.name)
				: 'Someone';
			const s = blank(
				'done',
				`Done, and ${assignee} was paid`,
				task.approval
					? `${checker} checked it on ${shortDate(task.approval.at)} and said it looks good.`
					: 'Someone checked it and said it looks good.'
			);
			s.tag = { label: 'Done', tone: 'green' };
			const rows: PaidRow[] = [{ label: 'For the task', value: `${base} ECO` }];
			if (pay.adjustedEco !== 0)
				rows.push({
					label: 'Adjusted on Puckstack',
					value: `${pay.adjustedEco > 0 ? '+' : '−'}${Math.abs(pay.adjustedEco)} ECO`
				});
			if (pay.onTimeEco > 0)
				rows.push({ label: 'Finished on time', value: `+${pay.onTimeEco} ECO` });
			if (pay.lateEco > 0) rows.push({ label: 'Finished late', value: `−${pay.lateEco} ECO` });
			if (pay.boostEco > 0)
				rows.push({
					label: `Boosted by ${boosterNames(task)}`,
					value: `+${pay.boostEco} ECO`
				});
			s.paid = {
				rows,
				to: `Paid to ${assignee}`,
				total: `${pay.eco} ECO · ${pay.xp} XP`
			};
			if (has('thank')) s.secondary = act('thank', `Say thanks to ${givenName(assignee)}`);
			if (task.thankedBy > 0) s.under = `${thankedBy(task.thankedBy)}.`;
			return s;
		}

		case 'cancelled': {
			const who = task.cancel?.byCreator ? 'The person who posted it' : 'A steward';
			const reason = task.cancel?.reason ? `: ${task.cancel.reason}` : '.';
			const s = blank('cancelled', 'No longer needed', `${who} cancelled this${reason}`);
			const returned = task.cancel?.boostsReturned ?? 0;
			if (returned > 0) {
				if (!/[.!?…]$/.test(s.line)) s.line += '.';
				s.line += ` The ${returned} ECO in boosts went back to the people who gave it.`;
			}
			s.tag = { label: 'Cancelled', tone: 'grey' };
			return s;
		}

		case 'archived': {
			const s = blank('archived', 'Put away', 'This task is finished and archived.');
			s.tag = { label: 'Archived', tone: 'grey' };
			return s;
		}
	}
}

/** "Ana and Tomás", or "5 people" when the names would not fit the row. */
function boosterNames(task: TaskDetail): string {
	const names = task.boosters.map((b) => givenName(b.person.name));
	return names.length > 3 ? `${names.length} people` : joinAnd(names);
}

function giveBackFree(task: TaskDetail): Situation['more'] {
	if (!task.actions.includes('give_back')) return null;
	return {
		action: 'give_back',
		label: "I can't finish it",
		line: task.dueAt
			? `Give it back to the list. It costs you nothing before ${dayNameOnly(task.dueAt)}.`
			: 'Give it back to the list. It costs you nothing.'
	};
}

function dayNameOnly(iso: string): string {
	return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(
		new Date(iso)
	);
}

function latestChangesReview(task: TaskDetail) {
	for (let i = task.reviews.length - 1; i >= 0; i--) {
		if (task.reviews[i].decision === 'changes') return task.reviews[i];
	}
	return null;
}
