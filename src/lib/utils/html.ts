/**
 * Escape text for HTML: element content and quoted attribute values.
 *
 * Every piece of member-written text that goes into an HTML email passes
 * through this. Svelte escapes on its own; emails are built as strings.
 */
export function escapeHtml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}
