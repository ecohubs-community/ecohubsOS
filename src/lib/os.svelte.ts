/**
 * Shell-wide UI state.
 *
 * This used to be the desktop's window manager (open app, wallpaper, contrast,
 * deep links). Since every app became a page with its own URL, navigation does
 * that job, and only the feedback form is left: it can be opened from the
 * account menu or from anywhere that wants to prefill a message.
 */
class OSState {
	feedbackOpen = $state(false);

	/**
	 * Prefill for the feedback form, set when it is opened from an access
	 * request so the member does not have to explain what they are asking for.
	 * Cleared on close.
	 */
	feedbackPrefill = $state<{ subject: string; message: string } | null>(null);

	openFeedback(prefill: { subject: string; message: string } | null = null) {
		this.feedbackPrefill = prefill;
		this.feedbackOpen = true;
	}

	closeFeedback() {
		this.feedbackOpen = false;
		this.feedbackPrefill = null;
	}
}

export const os = new OSState();
