import { describe, expect, it } from 'vitest';
import { sortMembers, type SortableMember } from './sort';

function m(name: string, over: Partial<SortableMember> = {}): SortableMember {
	return {
		name,
		groups: ['EcoHubs Member'],
		onboardingStatus: 'Complete',
		lastLogin: null,
		xp: null,
		...over
	};
}

const names = (list: SortableMember[]) => list.map((x) => x.name);

describe('sortMembers', () => {
	it('sorts names without caring about case', () => {
		const list = [m('carla'), m('Ana'), m('Bo')];
		expect(names(sortMembers(list, 'name', 'asc'))).toEqual(['Ana', 'Bo', 'carla']);
		expect(names(sortMembers(list, 'name', 'desc'))).toEqual(['carla', 'Bo', 'Ana']);
	});

	it('ranks roles and keeps people who have not logged in last', () => {
		const list = [
			m('Mem'),
			m('Adm', { groups: ['EcoHubs Member', 'EcoHubs Admin'] }),
			m('Inv', { pendingLogin: true, groups: [] }),
			m('Ste', { groups: ['EcoHubs Member', 'EcoHubs Steward'] }),
			m('Tri', { groups: [] })
		];
		expect(names(sortMembers(list, 'role', 'desc'))).toEqual(['Adm', 'Ste', 'Mem', 'Tri', 'Inv']);
		expect(names(sortMembers(list, 'role', 'asc'))).toEqual(['Tri', 'Mem', 'Ste', 'Adm', 'Inv']);
	});

	it('orders onboarding by how far along each person is', () => {
		const list = [
			m('Done'),
			m('None', { onboardingStatus: 'Not Started' }),
			m('Half', { onboardingStatus: 'In Progress', onboardingPending: ['a', 'b'] }),
			m('Most', { onboardingStatus: 'In Progress', onboardingPending: ['a'] })
		];
		expect(names(sortMembers(list, 'onboarding', 'asc', 4))).toEqual([
			'None',
			'Half',
			'Most',
			'Done'
		]);
	});

	it('puts missing last logins and points at the end in both directions', () => {
		const list = [
			m('Never'),
			m('Old', { lastLogin: '2026-01-01T00:00:00Z', xp: 10 }),
			m('New', { lastLogin: '2026-12-01T00:00:00Z', xp: 500 })
		];
		expect(names(sortMembers(list, 'lastLogin', 'desc'))).toEqual(['New', 'Old', 'Never']);
		expect(names(sortMembers(list, 'lastLogin', 'asc'))).toEqual(['Old', 'New', 'Never']);
		expect(names(sortMembers(list, 'xp', 'desc'))).toEqual(['New', 'Old', 'Never']);
		expect(names(sortMembers(list, 'xp', 'asc'))).toEqual(['Old', 'New', 'Never']);
	});

	it('breaks ties by name and leaves the input alone', () => {
		const list = [m('Zed', { xp: 5 }), m('Amy', { xp: 5 })];
		expect(names(sortMembers(list, 'xp', 'desc'))).toEqual(['Amy', 'Zed']);
		expect(names(list)).toEqual(['Zed', 'Amy']);
	});
});
