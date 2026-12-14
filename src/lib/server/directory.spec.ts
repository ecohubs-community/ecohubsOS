import { describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/db', () => ({ db: {} }));
const { experienceTags } = await import('./directory');

describe('experienceTags', () => {
	it("shows a member's own tag once when it repeats an area", () => {
		expect(
			experienceTags({
				experienceAreas: '["building"]',
				experienceCustom: '["natural building","Retrofits","retrofits"]'
			})
		).toEqual(['Natural building', 'Retrofits']);
	});
});
