/**
 * Everyday words for the task board. Isomorphic, and the only place this
 * wording lives, so a card, the action box and a to-do say the same thing.
 *
 * Dates are formatted in UTC like `formatDay` in `$lib/members.ts`, so the
 * server and the browser render the same text. Deadlines under two days away
 * read in hours, where the time zone matters most.
 */

import { FORMER_MEMBER } from '$lib/members';
import type { TaskAudience, TaskState } from '$lib/tasks/types';

/** dark: solid green, a call to act. green: pale green, going well. amber: late or needs changes. grey: everything else. */
export type Tone = 'dark' | 'green' | 'amber' | 'grey';

export interface Tag {
	label: string;
	tone: Tone;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------
// Who can work on it
// ---------------------------------------------------------------------------

export const AUDIENCE_LABEL: Record<TaskAudience, string> = {
	everyone: 'Everyone',
	some_experience: 'Some experience',
	experienced: 'Experienced Members',
	steward: 'A steward',
	admin: 'An admin'
};

/** One line under the option, e.g. in the create form. */
export const AUDIENCE_LINE: Record<TaskAudience, string> = {
	everyone: 'Anyone in EcoHubs, including people who just joined.',
	some_experience: 'Members at Level 1 and up.',
	experienced: 'Members at Level 2 and up.',
	steward: 'Stewards and admins.',
	admin: 'Admins only.'
};

/** "Anyone can work on it", on the task page under the title. */
export const AUDIENCE_SENTENCE: Record<TaskAudience, string> = {
	everyone: 'Anyone can work on it',
	some_experience: 'For Level 1 and up',
	experienced: 'For Level 2 and up',
	steward: 'For stewards',
	admin: 'For admins'
};

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

export interface CardTagInput {
	state: TaskState;
	waitsFor: readonly number[];
	assigneeId: string | null;
	dueAt: string | null;
}

/** The tag on a card, from the viewer's side. */
export function cardTag(task: CardTagInput, viewerId: string, now: Date = new Date()): Tag {
	const mine = task.assigneeId !== null && task.assigneeId === viewerId;
	switch (task.state) {
		case 'open':
			return task.waitsFor.length > 0
				? { label: waitsForLabel(task.waitsFor), tone: 'grey' }
				: { label: 'Free to take', tone: 'dark' };
		case 'taken':
			return mine
				? { label: "You're on it", tone: 'green' }
				: { label: 'Someone is on it', tone: 'grey' };
		case 'overdue':
			return { label: overdueBy(task.dueAt, now), tone: 'amber' };
		case 'in_review':
			return { label: 'Waiting for a check', tone: 'grey' };
		case 'changes_requested':
			return { label: 'Needs a few changes', tone: 'amber' };
		case 'done':
			return { label: 'Done', tone: 'green' };
		case 'cancelled':
			return { label: 'Cancelled', tone: 'grey' };
		case 'archived':
			return { label: 'Archived', tone: 'grey' };
	}
}

/** "Waits for step 2", "Waits for steps 1 and 2". Step numbers are 1-based. */
export function waitsForLabel(steps: readonly number[]): string {
	if (steps.length === 1) return `Waits for step ${steps[0]}`;
	return `Waits for steps ${joinAnd(steps.map(String))}`;
}

export function joinAnd(items: readonly string[]): string {
	if (items.length <= 1) return items.join('');
	return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Boosts
// ---------------------------------------------------------------------------

/**
 * Who boosted and how much, in two parts so a verb fits between them:
 * "Ana and Tomás" + ", 25 ECO each"; "Ana" + ", 50 ECO"; and with different
 * amounts "Ana (50 ECO) and Tomás (25 ECO)" + "".
 */
export function boostedBy(boosts: readonly { name: string; eco: number }[]): {
	who: string;
	amount: string;
} {
	const same = boosts.every((b) => b.eco === boosts[0].eco);
	if (!same) return { who: joinAnd(boosts.map((b) => `${b.name} (${b.eco} ECO)`)), amount: '' };
	return {
		who: joinAnd(boosts.map((b) => b.name)),
		amount: boosts.length ? `, ${boosts[0].eco} ECO${boosts.length > 1 ? ' each' : ''}` : ''
	};
}

/** "+50 boosted", "+50 boosted by 2 people". */
export function boostChip(eco: number, people: number): string {
	return `+${eco} boosted${people > 1 ? ` by ${people} people` : ''}`;
}

/** "Thanked by 2 people". */
export function thankedBy(people: number): string {
	return `Thanked by ${people} ${people === 1 ? 'person' : 'people'}`;
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

function toDate(value: Date | string): Date {
	return value instanceof Date ? value : new Date(value);
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const MONTH_DAY = new Intl.DateTimeFormat('en-US', {
	month: 'short',
	day: 'numeric',
	timeZone: 'UTC'
});

function utcDay(d: Date): number {
	return Math.floor(d.getTime() / DAY);
}

/** "3 pm", "10:30 am". */
export function clock(value: Date | string): string {
	const d = toDate(value);
	const h = d.getUTCHours();
	const m = d.getUTCMinutes();
	const hour = h % 12 === 0 ? 12 : h % 12;
	const suffix = h < 12 ? 'am' : 'pm';
	return m === 0 ? `${hour} ${suffix}` : `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** "Dec 21". */
export function shortDate(value: Date | string): string {
	return MONTH_DAY.format(toDate(value));
}

/** "Monday, Dec 21". */
export function longDate(value: Date | string): string {
	const d = toDate(value);
	return `${WEEKDAY.format(d)}, ${MONTH_DAY.format(d)}`;
}

/** "Monday" within the last or next six days, else "Dec 2". */
export function dayName(value: Date | string, now: Date = new Date()): string {
	const d = toDate(value);
	const diff = Math.abs(utcDay(d) - utcDay(now));
	return diff <= 6 ? WEEKDAY.format(d) : MONTH_DAY.format(d);
}

/** "today, 3 pm", "tomorrow, 3 pm", "Wednesday, 3 pm", "Monday, Dec 21, 3 pm". */
export function when(value: Date | string, now: Date = new Date()): string {
	const d = toDate(value);
	const days = utcDay(d) - utcDay(now);
	if (days === 0) return `today, ${clock(d)}`;
	if (days === 1) return `tomorrow, ${clock(d)}`;
	if (days > 1 && days <= 6) return `${WEEKDAY.format(d)}, ${clock(d)}`;
	return `${longDate(d)}, ${clock(d)}`;
}

/** "4 days", "20 hours", "less than an hour". */
export function remaining(due: Date | string | null, now: Date = new Date()): string {
	if (!due) return '';
	const ms = toDate(due).getTime() - now.getTime();
	if (ms < HOUR) return 'less than an hour';
	if (ms < 2 * DAY) {
		const h = Math.floor(ms / HOUR);
		return `${h} ${h === 1 ? 'hour' : 'hours'}`;
	}
	return `${Math.floor(ms / DAY)} days`;
}

/** "4 days left", "20 hours left", "Less than an hour left". */
export function timeLeft(due: Date | string | null, now: Date = new Date()): string {
	const r = remaining(due, now);
	return r ? `${r.charAt(0).toUpperCase()}${r.slice(1)} left` : '';
}

/** "in 4 days", "in 20 hours". For cards and to-dos. */
export function dueIn(due: Date | string | null, now: Date = new Date()): string {
	const r = remaining(due, now);
	return r === 'less than an hour' ? 'within the hour' : r ? `in ${r}` : '';
}

/** "1 day overdue", "3 days overdue", "Overdue". */
export function overdueBy(due: Date | string | null, now: Date = new Date()): string {
	if (!due) return 'Overdue';
	const days = Math.floor((now.getTime() - toDate(due).getTime()) / DAY);
	if (days < 1) return 'Overdue';
	return `${days} ${days === 1 ? 'day' : 'days'} overdue`;
}

/** "today", "yesterday", "9 days ago". */
export function ago(value: Date | string, now: Date = new Date()): string {
	const days = utcDay(now) - utcDay(toDate(value));
	if (days <= 0) return 'today';
	if (days === 1) return 'yesterday';
	return `${days} days ago`;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/**
 * The description's first non-empty line with Markdown marks stripped, for a
 * card. Plain text: the caller renders it as text, never as HTML.
 */
export function firstLine(md: string, max = 160): string {
	const line =
		md
			.split('\n')
			.map((l) => l.trim())
			.find((l) => l.length > 0 && !/^(-{3,}|\*{3,}|_{3,})$/.test(l)) ?? '';
	const plain = line
		.replace(/^#{1,6}\s+/, '')
		.replace(/^>\s*/, '')
		.replace(/^([-*+]|\d+[.)])\s+/, '')
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/(\*\*|__)(.+?)\1/g, '$2')
		.replace(/(\*|_)(.+?)\1/g, '$2')
		.replace(/`([^`]*)`/g, '$1')
		.replace(/~~(.+?)~~/g, '$1')
		.trim();
	return plain.length > max ? plain.slice(0, max - 1).trimEnd() + '…' : plain;
}

/** "Ana P.": the first name and the last name's initial, as cards show people. */
export function shortName(name: string | null | undefined): string {
	if (name === FORMER_MEMBER) return name;
	const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return 'Someone';
	if (parts.length === 1) return parts[0];
	return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

/** "Medium · +250 ECO". */
export function rewardChip(sizeLabel: string, eco: number): string {
	return `${sizeLabel} · +${eco} ECO`;
}

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** "One", "Two" … "Nine", then digits. */
export function countWord(n: number): string {
	return NUMBER_WORDS[n] ?? String(n);
}
