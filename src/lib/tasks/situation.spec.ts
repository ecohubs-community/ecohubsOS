import { describe, expect, it } from 'vitest';
import { levelHint, situationFor } from './situation';
import type { TaskDetail } from './view';
import type { TaskAction } from './actions';
import { JONAS, LEA, NOW, at, detail, me, person } from './test/fixtures';
import { cardTag, firstLine, overdueBy, timeLeft, when } from './words';

const mine = (o: Partial<TaskDetail>, actions: TaskAction[]) =>
	situationFor(detail({ assignee: person('me', 'Me'), ...o }, actions), me, NOW);

describe('the action box, case by case', () => {
	it('free', () => {
		const s = situationFor(detail({}, ['take']), me, NOW);
		expect(s.kind).toBe('free');
		expect(s.headline).toBe('Up for it?');
		expect(s.line).toBe('You get 7 days. Finish by Wednesday, Dec 23 and you get 25 ECO more.');
		expect(s.primary).toEqual({ kind: 'action', action: 'take', label: "I'll do it" });
	});

	it('not for your level yet', () => {
		const s = situationFor(detail({ whoCanTake: 'experienced', blocked: 'level' }), me, NOW);
		expect(s.kind).toBe('notYet');
		expect(s.tag?.label).toBe('Experienced Members');
		expect(s.headline).toBe('This one is for Level 2 and up');
		expect(s.line).toBe("You're Level 1. Two Easy tasks, or one Medium, gets you there.");
	});

	it('holding 3 already', () => {
		const s = situationFor(detail({ blocked: 'full' }), me, NOW);
		expect(s.kind).toBe('full');
		expect(s.headline).toBe("You're already doing 3 tasks");
		expect(s.secondary).toMatchObject({ kind: 'link', label: 'See your tasks' });
	});

	it('waits for an earlier step', () => {
		const s = situationFor(detail({ waitsFor: [2], blocked: 'waiting' }), me, NOW);
		expect(s.kind).toBe('waiting');
		expect(s.tag?.label).toBe('Waits for step 2');
	});

	it("you're on it", () => {
		const s = mine({ state: 'taken', takenAt: at(-3), dueAt: at(4) }, ['submit', 'give_back']);
		expect(s.kind).toBe('mine');
		expect(s.headline).toBe('4 days left');
		expect(s.line).toBe('Finish by Sunday, Dec 20 for 25 ECO more.');
		expect(s.primary).toMatchObject({ action: 'submit', label: "I'm done, here's what I did" });
		expect(s.more).toMatchObject({ action: 'give_back', label: "I can't finish it" });
		expect(s.more?.line).toContain('It costs you nothing before Sunday');
	});

	it('yours and overdue', () => {
		const s = mine({ state: 'overdue', takenAt: at(-8), dueAt: at(-1), wentOverdue: true }, [
			'submit',
			'give_back'
		]);
		expect(s.kind).toBe('mineLate');
		expect(s.tag?.label).toBe('1 day overdue');
		expect(s.line).toBe(
			'The reward is now 90 ECO. If nothing comes in by tomorrow, 3 pm, it goes back to the list and 10 ECO comes off your balance.'
		);
		expect(s.more?.line).toBe(
			'Give it back now. Because it is overdue, 10 ECO comes off your balance.'
		);
	});

	it('someone asked to take over yours', () => {
		const s = mine(
			{
				state: 'overdue',
				dueAt: at(-1),
				wentOverdue: true,
				takeoverBy: LEA,
				takeoverRequestedAt: at(0)
			},
			['submit', 'keep', 'hand_over']
		);
		expect(s.kind).toBe('askedToHandOver');
		expect(s.headline).toBe('Lea asked to take over');
		expect(s.line).toBe(
			"Answer by tomorrow, 3 pm. If you don't, it moves to Lea and 10 ECO comes off your balance."
		);
		expect(s.primary).toMatchObject({ action: 'keep', label: 'Keep it for 3 more days' });
		expect(s.secondary).toMatchObject({ action: 'hand_over', label: 'Hand it over to Lea' });
		expect(s.under).toBe('Handing it over costs you nothing.');
	});

	it("someone else's and overdue", () => {
		const s = situationFor(
			detail({ state: 'overdue', assignee: JONAS, takenAt: at(-9), dueAt: at(-2) }, [
				'request_takeover'
			]),
			me,
			NOW
		);
		expect(s.kind).toBe('othersLate');
		expect(s.headline).toBe('Jonas is running late');
		expect(s.line).toBe('Jonas took this 9 days ago. You can offer to finish it.');
		expect(s.under).toBe('Jonas gets 24 hours to answer, and can keep it for 3 more days.');
	});

	it('overdue, seen by a trial member', () => {
		const s = situationFor(
			detail({
				state: 'overdue',
				assignee: JONAS,
				takenAt: at(-9),
				dueAt: at(-2),
				blocked: 'trial_late'
			}),
			{ ...me, role: 'trial', level: 0 },
			NOW
		);
		expect(s.kind).toBe('lateTrial');
		expect(s.primary).toBeNull();
		expect(s.under).toBe(
			'Members can offer to take over a late task. Finish one task of your own and you are a Member.'
		);
	});

	it('someone else is on it', () => {
		const s = situationFor(
			detail({ state: 'taken', assignee: person('ana', 'Ana'), takenAt: at(0), dueAt: at(5) }),
			me,
			NOW
		);
		expect(s.kind).toBe('others');
		expect(s.line).toBe('Ana took it on Wednesday and has 5 days left.');
	});

	it('waiting for a check, as reviewer', () => {
		const s = situationFor(
			detail(
				{
					state: 'in_review',
					assignee: JONAS,
					proofs: [
						{
							id: 'p',
							bodyMd: 'x',
							links: [],
							images: [],
							submittedBy: JONAS,
							createdAt: at(-3),
							onTime: true
						}
					]
				},
				['approve', 'request_changes']
			),
			me,
			NOW
		);
		expect(s.kind).toBe('review');
		expect(s.line).toBe(
			'Jonas sent this in on Sunday, on time. Read what Jonas did, then say what you think.'
		);
		expect(s.under).toBe('Asking for changes gives Jonas 7 more days.');
	});

	it('tells a reviewer their approval counted when one more is needed', () => {
		const proof = {
			id: 'p',
			bodyMd: 'x',
			links: [],
			images: [],
			submittedBy: JONAS,
			createdAt: at(-1),
			onTime: true
		};
		const s = situationFor(
			detail({
				state: 'in_review',
				assignee: JONAS,
				proofs: [proof],
				reviews: [
					{
						id: 'r',
						proofId: 'p',
						reviewer: person(me.id, me.name),
						decision: 'approve',
						note: null,
						createdAt: at(0)
					}
				]
			}),
			me,
			NOW
		);
		expect(s.kind).toBe('reviewedMine');
		expect(s.headline).toBe('You said it looks good');
		expect(s.primary).toBeNull();
	});

	it('waiting for a check, as the one who did it', () => {
		const s = mine({ state: 'in_review', bonusEarned: true }, []);
		expect(s.kind).toBe('waitingMine');
		expect(s.line).toBe(
			'Someone at Level 2 or a steward looks at it, usually within 3 days. You finished on time, so the extra 25 ECO is yours.'
		);
	});

	it('needs a few changes', () => {
		const s = mine(
			{
				state: 'changes_requested',
				dueAt: at(6.5),
				bonusEarned: true,
				reviews: [
					{
						id: 'r',
						proofId: 'p',
						reviewer: LEA,
						decision: 'changes',
						note: 'Add the Spanish terms.',
						createdAt: at(-0.5)
					}
				]
			},
			['submit', 'give_back']
		);
		expect(s.kind).toBe('changes');
		expect(s.headline).toBe('Lea asked for a few changes');
		expect(s.quote).toBe('Add the Spanish terms.');
		expect(s.line).toBe(
			'You have 6 days. You finished on time the first time, so the extra 25 ECO stays yours.'
		);
		expect(s.primary).toMatchObject({ action: 'submit', label: 'Send it again' });
	});

	it.each([
		[113, '+13 ECO', '113 ECO · 170 XP'],
		[90, '−10 ECO', '90 ECO · 135 XP']
	])('done on Puckstack, paid %i ECO', (paidEco, adjusted, total) => {
		const s = situationFor(
			detail({
				state: 'done',
				assignee: JONAS,
				bonusEarned: true,
				approval: { reviewer: LEA, at: '2026-12-15T10:00:00Z', paidEco }
			}),
			me,
			NOW
		);
		expect(s.paid?.rows).toEqual([
			{ label: 'For the task', value: '100 ECO' },
			{ label: 'Adjusted on Puckstack', value: adjusted }
		]);
		expect(s.paid?.total).toBe(total);
	});

	it('done', () => {
		const s = situationFor(
			detail({
				state: 'done',
				assignee: JONAS,
				bonusEarned: true,
				approval: { reviewer: LEA, at: '2026-12-15T10:00:00Z' }
			}),
			me,
			NOW
		);
		expect(s.headline).toBe('Done, and Jonas was paid');
		expect(s.line).toBe('Lea checked it on Dec 15 and said it looks good.');
		expect(s.paid?.rows).toEqual([
			{ label: 'For the task', value: '100 ECO' },
			{ label: 'Finished on time', value: '+25 ECO' }
		]);
		expect(s.paid?.total).toBe('125 ECO · 188 XP');
		expect(s.paid?.to).toBe('Paid to Jonas');
	});

	const boosters = (...names: string[]) =>
		names.map((name) => ({ person: { id: name, name, avatar: null }, eco: 25 }));
	const finished = (over: Parameters<typeof detail>[0] = {}, actions: TaskAction[] = []) =>
		situationFor(detail({ state: 'done', assignee: JONAS, ...over }, actions), me, NOW);

	it('done, with boosts in the list and the total but not in the XP', () => {
		const s = finished({ bonusEarned: true, boosters: boosters('Ana Pereira', 'Tomás Lima') });
		expect(s.paid?.rows.at(-1)).toEqual({ label: 'Boosted by Ana and Tomás', value: '+50 ECO' });
		expect(s.paid?.total).toBe('175 ECO · 188 XP');
	});

	it('done late: the boost is not cut', () => {
		const s = finished({ wentOverdue: true, boosters: boosters('Ana', 'Tomás') });
		expect(s.paid?.total).toBe('140 ECO · 135 XP');
	});

	it('counts the boosters when there are too many to name', () => {
		const s = finished({ boosters: boosters('A', 'B', 'C', 'D') });
		expect(s.paid?.rows.at(-1)?.label).toBe('Boosted by 4 people');
	});

	it('done, offering thanks and counting them', () => {
		const s = finished({ thankedBy: 2, assignee: { ...JONAS, name: 'Jonas Keller' } }, ['thank']);
		expect(s.secondary).toMatchObject({ action: 'thank', label: 'Say thanks to Jonas' });
		expect(s.under).toBe('Thanked by 2 people.');
		expect(finished().secondary).toBeNull();
		expect(finished().under).toBeNull();
	});

	it('cancelled, saying what went back', () => {
		const cancelled = (reason: string | null) =>
			situationFor(
				detail({ state: 'cancelled', cancel: { reason, byCreator: false, boostsReturned: 50 } }),
				me,
				NOW
			).line;
		const back = 'The 50 ECO in boosts went back to the people who gave it.';
		expect(cancelled('Done elsewhere')).toBe(`A steward cancelled this: Done elsewhere. ${back}`);
		expect(cancelled('Done elsewhere!')).toBe(`A steward cancelled this: Done elsewhere! ${back}`);
		expect(cancelled(null)).toBe(`A steward cancelled this. ${back}`);
	});

	it('cancelled', () => {
		const s = situationFor(
			detail({
				state: 'cancelled',
				cancel: { reason: 'Done elsewhere', byCreator: false, boostsReturned: 0 }
			}),
			me,
			NOW
		);
		expect(s.headline).toBe('No longer needed');
		expect(s.line).toBe('A steward cancelled this: Done elsewhere');
	});
});

describe('levelHint', () => {
	it('counts tasks to the next level', () => {
		expect(levelHint(120, 2)).toBe('Two Easy tasks, or one Medium, gets you there.');
		expect(levelHint(380, 2)).toBe('One Easy task gets you there.');
	});
});

describe('words', () => {
	it('reads deadlines under two days in hours', () => {
		expect(timeLeft(at(4), NOW)).toBe('4 days left');
		expect(timeLeft(at(0.75), NOW)).toBe('18 hours left');
		expect(timeLeft(at(0.01), NOW)).toBe('Less than an hour left');
	});

	it('says how late', () => {
		expect(overdueBy(at(-1), NOW)).toBe('1 day overdue');
		expect(overdueBy(at(-3.5), NOW)).toBe('3 days overdue');
		expect(overdueBy(at(-0.2), NOW)).toBe('Overdue');
	});

	it('names the day', () => {
		expect(when(at(1), NOW)).toBe('tomorrow, 3 pm');
		expect(when(at(0), NOW)).toBe('today, 3 pm');
	});

	it('strips Markdown from the first line', () => {
		expect(firstLine('\n\n## **Translate** the [glossary](https://x.y)\nmore')).toBe(
			'Translate the glossary'
		);
		expect(firstLine('- <script>alert(1)</script>')).toBe('<script>alert(1)</script>');
	});

	it('tags cards from the viewer side', () => {
		expect(
			cardTag({ state: 'open', waitsFor: [], assigneeId: null, dueAt: null }, 'me').label
		).toBe('Free to take');
		expect(
			cardTag({ state: 'taken', waitsFor: [], assigneeId: 'me', dueAt: null }, 'me').label
		).toBe("You're on it");
		expect(
			cardTag({ state: 'open', waitsFor: [1, 2], assigneeId: null, dueAt: null }, 'me').label
		).toBe('Waits for steps 1 and 2');
	});
});
