/**
 * What a viewer may do with a task: the one place that decides it.
 *
 * Isomorphic. The task page draws its buttons from {@link availableActions}
 * and every task route refuses what it does not list, so the button and the
 * server cannot disagree. Capabilities (`can()`) settle role and status; the
 * level rules the board adds on top (who may review, take over, take an
 * "Experienced Member" task) live here and nowhere else.
 *
 * Deadlines are applied before anything reads a task (see
 * `$lib/server/tasks/materialise.ts`), so a task past its due date is already
 * `overdue` here and no clock is needed.
 */

import {
	can,
	isAtLeastRole,
	POLICY,
	resolveRole,
	type MemberContext,
	type Role
} from '$lib/policy';
import {
	FINAL_STATES,
	IN_PROGRESS_STATES,
	type TaskAudience,
	type TaskState
} from '$lib/tasks/types';

export type TaskAction =
	| 'take'
	| 'submit'
	| 'give_back'
	| 'request_takeover'
	| 'keep'
	| 'hand_over'
	| 'approve'
	| 'request_changes'
	| 'approve_anyway'
	| 'release'
	| 'cancel'
	| 'reopen'
	| 'archive'
	| 'edit'
	| 'comment'
	| 'boost'
	| 'thank';

/**
 * Why the main action (take, or offer to take over) is not on offer, when the
 * viewer would otherwise expect it.
 *
 * - `waiting`: a step whose earlier steps are not settled yet.
 * - `level`: the task asks for a level the viewer has not reached.
 * - `role`: the task is for stewards or admins.
 * - `full`: already holding the most tasks one person may.
 * - `trial_late`: a trial member looking at someone's late task.
 */
export type BlockedReason = 'waiting' | 'level' | 'role' | 'full' | 'trial_late';

/** The fields of a task the rules read. */
export interface TaskForActions {
	state: TaskState;
	whoCanTake: TaskAudience;
	creatorId: string | null;
	assigneeId: string | null;
	takeoverRequestedBy: string | null;
	/** Computed: a "Starts after" step is not settled yet. Never stored. */
	waiting: boolean;
	/**
	 * Computed: the viewer already checked the latest work sent in. Only
	 * matters when a task needs more than one approval (imported tasks).
	 */
	reviewed?: boolean;
	/** Computed: the membership of the person doing it has ended. */
	doerLeft?: boolean;
}

/** The person looking, with the counts the rules need. */
export interface Viewer extends MemberContext {
	id: string;
	/** Tasks they hold that are taken, overdue or need changes. */
	inProgress: number;
}

export interface AvailableActions {
	actions: ReadonlySet<TaskAction>;
	blocked: BlockedReason | null;
}

const FINAL: readonly TaskState[] = FINAL_STATES;
const IN_PROGRESS: readonly TaskState[] = IN_PROGRESS_STATES;

function isStewardOrAdmin(role: Role): boolean {
	return isAtLeastRole(role, 'steward');
}

/**
 * Whether "Who can work on it" lets this viewer take the task. Stewards and
 * admins always qualify for the level-based audiences.
 */
export function canTakeByAudience(audience: TaskAudience, viewer: MemberContext): boolean {
	const role = resolveRole(viewer.groups);
	switch (audience) {
		case 'everyone':
			return true;
		case 'some_experience':
			return viewer.level >= POLICY.levels.someExperience || isStewardOrAdmin(role);
		case 'experienced':
			return viewer.level >= POLICY.levels.experienced || isStewardOrAdmin(role);
		case 'steward':
			return isStewardOrAdmin(role);
		case 'admin':
			return role === 'admin';
	}
}

/** Why an audience refuses: a level the viewer can reach, or a role. */
function audienceBlock(audience: TaskAudience): BlockedReason {
	return audience === 'steward' || audience === 'admin' ? 'role' : 'level';
}

/**
 * Whether this viewer may check work on this task: Member and active, Level 2
 * or Steward/Admin, and never the person who posted it or did it, so two
 * people cannot pay each other.
 */
export function canReview(
	task: Pick<TaskForActions, 'creatorId' | 'assigneeId'>,
	viewer: Viewer
): boolean {
	if (!can('task.review', viewer).allowed) return false;
	const role = resolveRole(viewer.groups);
	if (viewer.level < POLICY.levels.review && !isStewardOrAdmin(role)) return false;
	return viewer.id !== task.creatorId && viewer.id !== task.assigneeId;
}

/** Whether this viewer may post a task with steps. */
export function canPostSteps(viewer: MemberContext): boolean {
	if (!can('task.create', viewer).allowed) return false;
	return viewer.level >= POLICY.levels.steps || isStewardOrAdmin(resolveRole(viewer.groups));
}

export function availableActions(task: TaskForActions, viewer: Viewer): AvailableActions {
	const actions = new Set<TaskAction>();
	let blocked: BlockedReason | null = null;

	if (!can('task.view', viewer).allowed) return { actions, blocked };

	const role = resolveRole(viewer.groups);
	const manage = can('task.manage', viewer).allowed;
	const mayTake = can('task.take', viewer).allowed;
	const isAssignee = task.assigneeId !== null && task.assigneeId === viewer.id;
	const isCreator = task.creatorId !== null && task.creatorId === viewer.id;
	const full = viewer.inProgress >= POLICY.tasks.maxInProgress;
	const pendingTakeover = task.takeoverRequestedBy !== null;
	const untakenOpen = task.state === 'open' && task.assigneeId === null;
	const final = FINAL.includes(task.state);

	actions.add('comment');

	// Taking an open task.
	if (untakenOpen && mayTake) {
		if (task.waiting) blocked = 'waiting';
		else if (!canTakeByAudience(task.whoCanTake, viewer)) blocked = audienceBlock(task.whoCanTake);
		else if (full) blocked = 'full';
		else actions.add('take');
	}

	// The assignee's own work.
	if (isAssignee && IN_PROGRESS.includes(task.state)) {
		actions.add('submit');
		if (task.state === 'overdue' && pendingTakeover) {
			actions.add('keep');
			actions.add('hand_over');
		} else {
			actions.add('give_back');
		}
	}

	// Offering to finish someone's late task.
	if (task.state === 'overdue' && !isAssignee && !pendingTakeover && mayTake) {
		if (viewer.level < POLICY.levels.takeover) blocked = role === 'trial' ? 'trial_late' : 'level';
		else if (!canTakeByAudience(task.whoCanTake, viewer)) blocked = audienceBlock(task.whoCanTake);
		else if (full) blocked = 'full';
		else actions.add('request_takeover');
	}

	// Giving ECO: on top of the reward while someone can still finish it, or as
	// thanks once it is done. Never to yourself.
	if (can('eco.spend', viewer).allowed && !isAssignee) {
		if (task.state === 'open' || IN_PROGRESS.includes(task.state)) actions.add('boost');
		if (task.state === 'done' && task.assigneeId !== null && !task.doerLeft) actions.add('thank');
	}

	// Checking work.
	if (task.state === 'in_review' && !task.reviewed && canReview(task, viewer)) {
		actions.add('approve');
		actions.add('request_changes');
	}

	// Stewards and admins.
	if (manage) {
		if (
			(task.state === 'in_review' || task.state === 'changes_requested') &&
			!isAssignee &&
			!isCreator
		)
			actions.add('approve_anyway');
		if (IN_PROGRESS.includes(task.state)) actions.add('release');
		if (task.state === 'cancelled') actions.add('reopen');
		if (task.state === 'done' || task.state === 'cancelled') actions.add('archive');
	}

	// Cancel and edit: the creator while nobody holds it, a steward until it is final.
	if ((isCreator && untakenOpen) || (manage && !final)) {
		actions.add('cancel');
		actions.add('edit');
	}

	return { actions, blocked };
}

/** Throw-free check for one action. */
export function mayDo(action: TaskAction, task: TaskForActions, viewer: Viewer): boolean {
	return availableActions(task, viewer).actions.has(action);
}
