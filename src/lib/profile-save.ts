/** The Profile tab's fields as the editor holds them. */
export interface ProfileForm {
	displayName: string;
	bio: string;
	whyJoined: string;
	location: string;
	timePerWeek: string;
	languages: string[];
	contribution: string;
	experienceAreas: string[];
	experienceCustom: string[];
	hopingToLearn: string;
	profileValues: string[];
	meetingSchedulingUrl: string;
}

/**
 * Save some of the member's own profile fields. Returns the server's message
 * when it refuses them, or null when they were saved.
 */
export async function patchProfile(body: Record<string, unknown>): Promise<string | null> {
	try {
		const res = await fetch('/api/profile', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		});
		if (res.ok) return null;
		const data = await res.json().catch(() => ({}));
		return data.message ?? 'Saving didn’t work. Try again in a moment.';
	} catch {
		return 'Saving didn’t work. Check your connection and try again.';
	}
}
