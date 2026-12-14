import { json, error } from '@sveltejs/kit';
import { and, eq, isNull, ne } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { fetchDiscordUsername } from '$lib/server/discord';

/**
 * Fill in the member's Discord username from the account they connected, for
 * members who linked Discord before usernames were stored. Called when the
 * Contact tab opens. Does nothing when a username is already stored.
 */
export const POST: RequestHandler = async ({ locals }) => {
	if (!locals.user) error(401, 'Unauthorized');

	const me = await db.query.user.findFirst({
		where: eq(user.id, locals.user.id),
		columns: { discordUserId: true, discordUsername: true }
	});
	if (!me) error(404, 'User not found');
	if (me.discordUsername || !me.discordUserId) {
		return json({ discordUsername: me.discordUsername ?? null });
	}

	const looked = me.discordUserId;
	const discordUsername = await fetchDiscordUsername(looked);
	if (discordUsername) {
		// The lookup takes a moment. Write only if nothing changed meanwhile: no
		// username saved by hand, the same Discord account, and not an exit
		// (which clears contact fields).
		await db
			.update(user)
			.set({ discordUsername, updatedAt: new Date() })
			.where(
				and(
					eq(user.id, locals.user.id),
					isNull(user.discordUsername),
					eq(user.discordUserId, looked),
					ne(user.membershipStatus, 'exited')
				)
			);
	}
	const now = await db.query.user.findFirst({
		where: eq(user.id, locals.user.id),
		columns: { discordUsername: true }
	});
	return json({ discordUsername: now?.discordUsername ?? null });
};
