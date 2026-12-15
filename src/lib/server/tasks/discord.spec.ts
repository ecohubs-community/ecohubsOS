import { describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/db', () => ({ db: {} }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const { finishedMessage, newTaskMessage, plain } = await import('./discord');

describe('task Discord posts', () => {
	it('names a new task, its reward and its page', () => {
		expect(
			newTaskMessage({
				title: 'Draft the January newsletter',
				size: 'medium',
				eco: 250,
				url: 'https://os.test/tasks/t1'
			})
		).toBe(
			'🧩 New task: **Draft the January newsletter**\nMedium · 250 ECO · https://os.test/tasks/t1'
		);
	});

	it('posts a task with steps once, with its total and bonus', () => {
		const text = newTaskMessage({
			title: 'Plan the meetup',
			size: 'easy',
			eco: 450,
			url: 'u',
			steps: 3,
			bonus: 45
		});
		expect(text).toContain('3 steps');
		expect(text).toContain('450 ECO in all, +45 when every step is done');
	});

	it('keeps titles from turning into formatting', () => {
		expect(plain('**bold** _x_ `y`')).toBe('\\*\\*bold\\*\\* \\_x\\_ \\`y\\`');
		expect(finishedMessage({ title: 'A', doer: 'Jonas', eco: 125, url: 'u' })).toBe(
			'✅ **Jonas** finished **A** and earned 125 ECO · u'
		);
	});
});
