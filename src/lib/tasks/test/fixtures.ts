/** Shared task shapes for unit and component specs. */
import type { TaskAction } from '$lib/tasks/actions';
import type { Person, TaskDetail, ViewerSummary } from '$lib/tasks/view';

// Wednesday, Dec 16 2026, 15:00 UTC.
export const NOW = new Date('2026-12-16T15:00:00Z');
export const DAY = 86_400_000;
export const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();

export const person = (id: string, name: string): Person => ({ id, name, avatar: null });
export const JONAS = person('jonas', 'Jonas');
export const LEA = person('lea', 'Lea');
export const MAYA = person('maya', 'Maya R.');

export const me: ViewerSummary = {
	id: 'me',
	name: 'Me',
	role: 'member',
	level: 1,
	xp: 120,
	inProgress: 0,
	canCreate: true,
	canPostSteps: false,
	canManage: false
};

export function detail(o: Partial<TaskDetail> = {}, actions: TaskAction[] = []): TaskDetail {
	return {
		id: 't1',
		title: 'Translate the glossary',
		firstLine: 'Translate it',
		size: 'easy',
		rewardEco: 100,
		whoCanTake: 'everyone',
		state: 'open',
		groupId: null,
		stepIndex: null,
		groupTitle: null,
		stepCount: null,
		waitsFor: [],
		creator: MAYA,
		assignee: null,
		takeoverBy: null,
		takenAt: null,
		dueAt: null,
		submittedAt: null,
		completedAt: null,
		takeoverRequestedAt: null,
		createdAt: at(-14),
		bonusEarned: false,
		wentOverdue: false,
		boostEco: 0,
		boosterCount: 0,
		thankedBy: 0,
		actions: ['comment', ...actions],
		blocked: null,
		descriptionMd: 'Translate it',
		deliverable: 'Online',
		group: null,
		proofs: [],
		reviews: [],
		comments: [],
		history: [],
		boosters: [],
		cancel: null,
		approval: null,
		...o
	};
}
