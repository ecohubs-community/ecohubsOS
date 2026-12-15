import { describe, expect, it } from 'vitest';
import {
	contactTodos,
	closesIn,
	confirmationTodos,
	emailTodos,
	onboardingTodos,
	profileTodo,
	sortTodos,
	voteTodos,
	type OnboardingCardSummary,
	type ProposalSummary
} from './todo';

const NOW = new Date('2026-12-11T12:00:00Z');
const inDays = (d: number) => new Date(NOW.getTime() + d * 86_400_000).toISOString();

function proposal(p: Partial<ProposalSummary>): ProposalSummary {
	return {
		id: 'p1',
		title: 'A proposal',
		status: 'active',
		voteClosesAt: inDays(3),
		linkedApplicationId: null,
		userHasVoted: false,
		...p
	};
}

function card(c: Partial<OnboardingCardSummary>): OnboardingCardSummary {
	return {
		id: 'c1',
		fullName: 'Ana',
		stage: 'accepted',
		reminderSentAt: null,
		buddyCallInvitedAt: null,
		buddyCallAt: null,
		onboardingCompletedAt: null,
		lastLoginAt: null,
		standbyUntil: null,
		daysSinceAccepted: 2,
		...c
	};
}

describe('closesIn', () => {
	it('words the time left', () => {
		expect(closesIn(inDays(0.2), NOW)).toBe('today');
		expect(closesIn(inDays(1.2), NOW)).toBe('tomorrow');
		expect(closesIn(inDays(4.5), NOW)).toBe('in 4 days');
		expect(closesIn(inDays(-1), NOW)).toBe('now');
		expect(closesIn(null, NOW)).toBeNull();
	});
});

describe('voteTodos', () => {
	it('lists only open proposals the member has not voted on, soonest first', () => {
		const items = voteTodos(
			[
				proposal({ id: 'late', voteClosesAt: inDays(5) }),
				proposal({ id: 'voted', userHasVoted: true }),
				proposal({ id: 'closed', status: 'closed' }),
				proposal({ id: 'soon', voteClosesAt: inDays(0.5) })
			],
			NOW
		);
		expect(items.map((i) => i.id)).toEqual(['vote:soon', 'vote:late']);
		expect(items[0].urgent).toBe(true);
		expect(items[1].urgent).toBe(false);
		expect(items[0].href).toBe('/votes?proposal=soon');
	});

	it('labels application votes as applications', () => {
		const [item] = voteTodos([proposal({ linkedApplicationId: 'a1' })], NOW);
		expect(item.kind).toBe('application');
		expect(item.kicker.startsWith('Application')).toBe(true);
	});
});

describe('onboardingTodos', () => {
	it('asks for a reminder only when none was sent', () => {
		expect(onboardingTodos([card({ stage: 'reminder' })], NOW)).toHaveLength(1);
		expect(
			onboardingTodos([card({ stage: 'reminder', reminderSentAt: inDays(-1) })], NOW)
		).toHaveLength(0);
	});

	it('asks for a buddy call once someone logged in, until they are invited', () => {
		const [item] = onboardingTodos([card({ stage: 'logged_in' })], NOW);
		expect(item.title).toBe('Organize a buddy call with Ana');
		expect(
			onboardingTodos([card({ stage: 'logged_in', buddyCallInvitedAt: inDays(-1) })], NOW)
		).toHaveLength(0);
	});

	it('brings back a standby member only once their date has passed', () => {
		expect(
			onboardingTodos([card({ stage: 'standby', standbyUntil: inDays(2) })], NOW)
		).toHaveLength(0);
		expect(
			onboardingTodos([card({ stage: 'standby', standbyUntil: inDays(-1) })], NOW)
		).toHaveLength(1);
	});

	it('leaves members who need nothing off the list', () => {
		expect(
			onboardingTodos([card({ stage: 'accepted' }), card({ stage: 'complete' })], NOW)
		).toEqual([]);
	});
});

describe('emails and confirmations', () => {
	it('marks a suspension notice urgent and an inactivity nudge not', () => {
		const items = emailTodos([
			{ id: 'e1', displayName: 'Ben', kind: 'case_opened' },
			{ id: 'e2', displayName: 'Cy', kind: 'timer_warning' }
		]);
		expect(items.map((i) => i.urgent)).toEqual([true, false]);
	});

	it('lists approved applicants who have not been emailed, for admins', () => {
		const items = confirmationTodos([
			{
				id: 'a1',
				fullName: 'Dee',
				status: 'approved',
				votingResult: 'approved',
				confirmationEmailSentAt: null
			},
			{
				id: 'a2',
				fullName: 'Eli',
				status: 'approved',
				votingResult: 'approved',
				confirmationEmailSentAt: inDays(-1)
			},
			{
				id: 'a3',
				fullName: 'Fay',
				status: 'pending',
				votingResult: null,
				confirmationEmailSentAt: null
			}
		]);
		expect(items.map((i) => i.id)).toEqual(['confirm:a1']);
		expect(items[0].adminOnly).toBe(true);
	});
});

describe('profileTodo and sortTodos', () => {
	it('names what is missing from a profile', () => {
		expect(profileTodo({ avatar: null, bio: '' })[0].title).toBe(
			'Add a photo and a few lines about yourself'
		);
		expect(profileTodo({ avatar: 'x', bio: 'hi' })).toEqual([]);
	});

	it('puts urgent items first and keeps the rest in order', () => {
		const items = sortTodos([
			...profileTodo({ avatar: null, bio: null }),
			...voteTodos([proposal({ id: 'p', voteClosesAt: inDays(0.5) })], NOW)
		]);
		expect(items.map((i) => i.id)).toEqual(['vote:p', 'profile']);
	});
});

describe('contactTodos', () => {
	const req = {
		id: 'r1',
		note: 'Four families and a plot near Gandia.',
		expiresAt: '2027-01-12T10:00:00.000Z',
		requester: { id: 'u-7', name: 'Elena Ventura', avatar: null, meta: 'Member · Valencia' }
	};
	const day = (iso: string) => iso.slice(0, 10);

	it('lists an open request with the note, to answer inline', () => {
		const [t] = contactTodos([req], 'request', day);
		expect(t).toMatchObject({
			id: 'contact:r1',
			kind: 'contact',
			kicker: 'Contact request · closes 2027-01-12',
			title: 'Elena Ventura asked for your contact details',
			urgent: true,
			contact: { requestId: 'r1', note: req.note }
		});
	});

	it('hides requests while the member is not taking them', () => {
		expect(contactTodos([req], 'nobody', day)).toEqual([]);
		expect(contactTodos([req], 'all', day)).toEqual([]);
		expect(contactTodos([req], null, day)).toEqual([]);
	});
});

describe('taskTodos', () => {
	const now = new Date('2026-12-16T15:00:00Z');
	const DAYMS = 86_400_000;

	it('makes work waiting four days an urgent check', async () => {
		const { taskTodos } = await import('./todo');
		const [t] = taskTodos(
			[
				{
					kind: 'task_review',
					taskId: 't1',
					title: 'Translate the glossary',
					other: 'Jonas',
					at: new Date(now.getTime() - 4 * DAYMS).toISOString()
				}
			],
			now
		);
		expect(t).toMatchObject({ title: 'Check what Jonas did', urgent: true, href: '/tasks/t1' });
	});

	it('is not urgent after two days', async () => {
		const { taskTodos } = await import('./todo');
		const [t] = taskTodos(
			[
				{
					kind: 'task_review',
					taskId: 't1',
					title: 'x',
					other: 'Jonas',
					at: new Date(now.getTime() - 2 * DAYMS).toISOString()
				}
			],
			now
		);
		expect(t.urgent).toBe(false);
	});

	it('marks a takeover request urgent with its deadline', async () => {
		const { taskTodos } = await import('./todo');
		const [t] = taskTodos(
			[
				{
					kind: 'task_takeover',
					taskId: 't2',
					title: 'x',
					other: 'Lea',
					at: new Date(now.getTime() + 20 * 3_600_000).toISOString()
				}
			],
			now
		);
		expect(t).toMatchObject({
			title: 'Lea asked to take over',
			urgent: true,
			kicker: 'Task · answer by tomorrow, 11 am'
		});
	});

	it('marks your overdue task urgent and changes asked for not', async () => {
		const { taskTodos } = await import('./todo');
		const items = taskTodos(
			[
				{ kind: 'task_overdue', taskId: 'a', title: 'x', other: null, at: null },
				{ kind: 'task_changes', taskId: 'b', title: 'y', other: null, at: null }
			],
			now
		);
		expect(items.map((i) => i.urgent)).toEqual([true, false]);
	});
});
