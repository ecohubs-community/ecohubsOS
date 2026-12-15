import { describe, expect, it } from 'vitest';
import { ROLE_GROUPS } from '$lib/policy';
import {
	availableActions,
	canPostSteps,
	canReview,
	canTakeByAudience,
	type TaskAction,
	type TaskForActions,
	type Viewer
} from './actions';
import { TASK_AUDIENCES, TASK_STATES, type TaskAudience, type TaskState } from './types';

const M = [ROLE_GROUPS.member];
const S = [ROLE_GROUPS.member, ROLE_GROUPS.steward];
const A = [ROLE_GROUPS.member, ROLE_GROUPS.steward, ROLE_GROUPS.admin];

function viewer(o: Partial<Viewer> = {}): Viewer {
	return { id: 'me', groups: M, status: 'active', level: 1, inProgress: 0, ...o };
}
const trial = (o: Partial<Viewer> = {}) => viewer({ groups: [], level: 0, ...o });
const member = (level: number, o: Partial<Viewer> = {}) => viewer({ level, ...o });
const steward = (o: Partial<Viewer> = {}) => viewer({ groups: S, level: 0, ...o });
const admin = (o: Partial<Viewer> = {}) => viewer({ groups: A, level: 0, ...o });

function task(o: Partial<TaskForActions> = {}): TaskForActions {
	return {
		state: 'open',
		whoCanTake: 'everyone',
		creatorId: 'poster',
		assigneeId: null,
		takeoverRequestedBy: null,
		waiting: false,
		...o
	};
}

function actions(t: TaskForActions, v: Viewer): TaskAction[] {
	return [...availableActions(t, v).actions].sort();
}

const held = (state: TaskState, assigneeId = 'doer') => task({ state, assigneeId });

describe('canTakeByAudience', () => {
	const cases: [TaskAudience, Viewer, boolean][] = [
		['everyone', trial(), true],
		['some_experience', trial(), false],
		['some_experience', member(1), true],
		['experienced', member(1), false],
		['experienced', member(2), true],
		['experienced', steward(), true],
		['steward', member(5), false],
		['steward', steward(), true],
		['admin', steward(), false],
		['admin', admin(), true]
	];
	it.each(cases)('%s for %o → %s', (audience, v, expected) => {
		expect(canTakeByAudience(audience, v)).toBe(expected);
	});
});

describe('taking', () => {
	it('lets a trial member take an Everyone task', () => {
		expect(actions(task(), trial())).toContain('take');
	});

	it('says why a Level 1 member cannot take an Experienced Member task', () => {
		const r = availableActions(task({ whoCanTake: 'experienced' }), member(1));
		expect(r.actions.has('take')).toBe(false);
		expect(r.blocked).toBe('level');
	});

	it('lets a Level 0 steward take an Experienced Member task', () => {
		expect(actions(task({ whoCanTake: 'experienced' }), steward())).toContain('take');
	});

	it('names the role for a steward-only task', () => {
		expect(availableActions(task({ whoCanTake: 'steward' }), member(4)).blocked).toBe('role');
	});

	it('refuses a fourth task and says so', () => {
		const r = availableActions(task(), member(1, { inProgress: 3 }));
		expect(r.actions.has('take')).toBe(false);
		expect(r.blocked).toBe('full');
	});

	it('takes nothing that waits for an earlier step', () => {
		const r = availableActions(task({ waiting: true }), member(2));
		expect(r.actions.has('take')).toBe(false);
		expect(r.blocked).toBe('waiting');
	});

	it('lets the creator take their own task', () => {
		expect(actions(task(), member(1, { id: 'poster' }))).toContain('take');
	});

	it('offers nothing to a standby or exited member', () => {
		expect(actions(task(), member(2, { status: 'standby' }))).toEqual([]);
		expect(actions(task(), member(2, { status: 'exited' }))).toEqual([]);
	});
});

describe('the assignee', () => {
	const me = member(1, { id: 'doer', inProgress: 1 });

	it.each(['taken', 'changes_requested', 'overdue'] as const)(
		'can send in or give back from %s',
		(state) => {
			expect(actions(held(state), me)).toEqual(['comment', 'give_back', 'submit']);
		}
	);

	it('gets Keep and Hand over instead of give back while a takeover is pending', () => {
		const t = task({ state: 'overdue', assigneeId: 'doer', takeoverRequestedBy: 'lea' });
		expect(actions(t, me)).toEqual(['comment', 'hand_over', 'keep', 'submit']);
	});

	it('can do nothing but comment while the work waits for a check', () => {
		expect(actions(held('in_review'), me)).toEqual(['comment']);
	});
});

describe('takeover', () => {
	const late = held('overdue');

	it('needs Level 1', () => {
		expect(actions(late, member(1))).toContain('request_takeover');
		const r = availableActions(late, member(0));
		expect(r.actions.has('request_takeover')).toBe(false);
		expect(r.blocked).toBe('level');
	});

	it('shows a trial member the late task with no button and says why', () => {
		const r = availableActions(late, trial());
		expect(r.actions.has('request_takeover')).toBe(false);
		expect(r.blocked).toBe('trial_late');
	});

	it('respects the audience and the 3-task limit', () => {
		expect(
			availableActions(
				task({ state: 'overdue', assigneeId: 'x', whoCanTake: 'experienced' }),
				member(1)
			).blocked
		).toBe('level');
		expect(availableActions(late, member(2, { inProgress: 3 })).blocked).toBe('full');
	});

	it('is closed once someone has asked', () => {
		const t = task({ state: 'overdue', assigneeId: 'doer', takeoverRequestedBy: 'lea' });
		expect(actions(t, member(2))).not.toContain('request_takeover');
	});
});

describe('reviewing', () => {
	const waiting = task({ state: 'in_review', assigneeId: 'doer', creatorId: 'poster' });

	it('needs Level 2 or Steward', () => {
		expect(actions(waiting, member(1))).not.toContain('approve');
		expect(actions(waiting, member(2))).toEqual(['approve', 'comment', 'request_changes']);
		expect(actions(waiting, steward())).toContain('approve');
	});

	it('never lets the creator or the assignee check it, even a Level 3 creator', () => {
		expect(actions(waiting, member(3, { id: 'poster' }))).not.toContain('approve');
		expect(actions(waiting, member(3, { id: 'doer' }))).not.toContain('approve');
	});

	it('keeps trial members out whatever their level', () => {
		expect(canReview(waiting, trial({ level: 3 }))).toBe(false);
	});

	it('offers nothing more to check once you checked the latest work', () => {
		expect(actions({ ...waiting, reviewed: true }, member(2))).toEqual(['comment']);
	});
});

describe('stewards', () => {
	it('can approve anyway on review or changes, but not on their own task', () => {
		expect(actions(held('in_review'), steward())).toContain('approve_anyway');
		expect(actions(held('changes_requested'), steward())).toContain('approve_anyway');
		expect(
			actions(task({ state: 'in_review', assigneeId: 'x', creatorId: 'me' }), steward())
		).not.toContain('approve_anyway');
	});

	it('release what someone holds, reopen cancels, archive finished ones', () => {
		expect(actions(held('taken'), steward())).toContain('release');
		expect(actions(held('in_review'), steward())).not.toContain('release');
		expect(actions(task({ state: 'cancelled' }), steward())).toEqual(
			['archive', 'comment', 'reopen'].sort()
		);
		expect(actions(task({ state: 'done', assigneeId: 'x' }), steward())).toEqual([
			'archive',
			'comment',
			'thank'
		]);
	});
});

describe('cancel and edit', () => {
	it('lets the creator cancel and edit only while nobody holds it', () => {
		const me = member(1, { id: 'poster' });
		expect(actions(task(), me)).toEqual(expect.arrayContaining(['cancel', 'edit']));
		expect(actions(held('taken'), me)).not.toContain('cancel');
	});

	it('lets a steward cancel anything not final', () => {
		for (const state of ['open', 'taken', 'overdue', 'in_review', 'changes_requested'] as const)
			expect(actions(held(state), steward())).toContain('cancel');
		for (const state of ['done', 'cancelled', 'archived'] as const)
			expect(actions(held(state), steward())).not.toContain('cancel');
	});
});

describe('every state × viewer × audience', () => {
	const viewers: [string, Viewer][] = [
		['trial', trial()],
		['member L0', member(0)],
		['member L1', member(1)],
		['member L2', member(2)],
		['steward', steward()],
		['admin', admin()]
	];
	const sides = ['creator', 'assignee', 'other'] as const;

	it('only ever offers actions the rules allow', () => {
		let checked = 0;
		for (const state of TASK_STATES)
			for (const audience of TASK_AUDIENCES)
				for (const [, base] of viewers)
					for (const side of sides) {
						const v = { ...base, id: side === 'other' ? 'me' : side };
						const t = task({
							state,
							whoCanTake: audience,
							creatorId: 'creator',
							assigneeId: state === 'open' ? null : 'assignee'
						});
						const got = availableActions(t, v).actions;
						const isManage = v.groups.includes(ROLE_GROUPS.steward);

						// Nobody but the assignee sends in or gives back.
						if (got.has('submit') || got.has('give_back')) expect(side).toBe('assignee');
						// Take only on open tasks the audience allows.
						if (got.has('take')) {
							expect(state).toBe('open');
							expect(canTakeByAudience(audience, v)).toBe(true);
						}
						// Never review your own task or one you did.
						if (got.has('approve') || got.has('approve_anyway')) expect(side).toBe('other');
						// Steward-only actions.
						for (const a of ['release', 'reopen', 'archive', 'approve_anyway'] as const)
							if (got.has(a)) expect(isManage).toBe(true);
						// Nothing moves once done, except archiving and saying thanks.
						if (state === 'done')
							expect([...got].every((a) => ['comment', 'archive', 'thank'].includes(a))).toBe(true);
						// Boost: everyone but the doer, on anything open or in progress.
						expect(got.has('boost')).toBe(
							state === 'open' ||
								(side !== 'assignee' && ['taken', 'overdue', 'changes_requested'].includes(state))
						);
						// Thanks: everyone but the doer, once it is done.
						expect(got.has('thank')).toBe(side !== 'assignee' && state === 'done');
						checked++;
					}
		expect(checked).toBe(
			TASK_STATES.length * TASK_AUDIENCES.length * viewers.length * sides.length
		);
	});
});

describe('giving ECO on a task', () => {
	it('offers a boost in the three cases that block taking', () => {
		const cases: [TaskForActions, Viewer, string][] = [
			[task({ whoCanTake: 'experienced' }), member(1), 'level'],
			[task(), member(1, { inProgress: 3 }), 'full'],
			[held('overdue'), trial(), 'trial_late']
		];
		for (const [t, v, why] of cases) {
			const r = availableActions(t, v);
			expect(r.blocked).toBe(why);
			expect(r.actions.has('boost')).toBe(true);
		}
	});

	it('offers neither to a member on standby', () => {
		const v = member(2, { status: 'standby' });
		expect(actions(task(), v)).not.toContain('boost');
		expect(actions(held('done'), v)).not.toContain('thank');
	});

	it('has nobody to thank when the doer left or is not known', () => {
		expect(actions({ ...held('done'), doerLeft: true }, member(1))).not.toContain('thank');
		expect(actions(task({ state: 'done' }), member(1))).not.toContain('thank');
	});
});

describe('canPostSteps', () => {
	it('needs Level 2 or Steward, and Member', () => {
		expect(canPostSteps(member(1))).toBe(false);
		expect(canPostSteps(member(2))).toBe(true);
		expect(canPostSteps(steward())).toBe(true);
		expect(canPostSteps(trial({ level: 4 }))).toBe(false);
	});
});
