/**
 * The id a form makes before it sends something that moves ECO. The server
 * stores it as the new row's id, so sending the same thing again after a lost
 * answer finds the row instead of paying twice.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The key as sent, or a fresh one when there is none that can be used. */
export function requestKey(raw: unknown): string {
	return typeof raw === 'string' && UUID.test(raw) ? raw : crypto.randomUUID();
}

export const KEY_REUSED = 'This was already sent. Reload the page to see it.';
