/**
 * What the server hands the task pages: plain data, dates as ISO strings, so
 * the same shapes travel through a page load and through `GET /api/tasks`.
 * Built by `$lib/server/tasks/queries.ts`.
 */

import type { BlockedReason, TaskAction } from '$lib/tasks/actions';
import type { TaskSize } from '$lib/tasks/sizes';
import type { TaskAudience, TaskReviewDecision, TaskState } from '$lib/tasks/types';
import type { Role } from '$lib/policy';

export interface Person {
	/** Null for someone known only by name (imported from Puckstack) or a deleted account. */
	id: string | null;
	name: string;
	avatar: string | null;
}

export interface TaskCard {
	id: string;
	title: string;
	/** The description's first line, plain text. */
	firstLine: string;
	size: TaskSize;
	rewardEco: number;
	whoCanTake: TaskAudience;
	state: TaskState;
	groupId: string | null;
	/** 0-based. */
	stepIndex: number | null;
	/** The whole task's title, for a step. */
	groupTitle: string | null;
	/** How many steps its task has, for a step. */
	stepCount: number | null;
	/** 1-based step numbers this one still waits for; empty when it can start. */
	waitsFor: number[];
	creator: Person | null;
	assignee: Person | null;
	takeoverBy: Person | null;
	takenAt: string | null;
	dueAt: string | null;
	submittedAt: string | null;
	completedAt: string | null;
	takeoverRequestedAt: string | null;
	createdAt: string;
	bonusEarned: boolean;
	wentOverdue: boolean;
	/** ECO members added: held while the task is live, paid once it is done. */
	boostEco: number;
	/** How many people that came from. */
	boosterCount: number;
	/** How many people said thanks for it. */
	thankedBy: number;
	/** From `availableActions`, for this viewer. */
	actions: TaskAction[];
	blocked: BlockedReason | null;
}

export interface GroupCard {
	id: string;
	title: string;
	bonusEco: number;
	steps: TaskCard[];
}

export interface ProofView {
	id: string;
	bodyMd: string;
	links: string[];
	/** File names; the page builds `/api/tasks/<id>/images/<name>`. */
	images: string[];
	submittedBy: Person | null;
	createdAt: string;
	/** Sent in at or before the due date that applied then. */
	onTime: boolean;
}

export interface ReviewView {
	id: string;
	proofId: string;
	reviewer: Person | null;
	decision: TaskReviewDecision;
	note: string | null;
	createdAt: string;
}

export interface CommentView {
	id: string;
	user: Person | null;
	bodyMd: string;
	createdAt: string;
}

export interface HistoryItem {
	id: string;
	/** "Jonas took it", "Lea asked for a few changes". */
	text: string;
	createdAt: string;
}

export interface StepSummary {
	id: string;
	title: string;
	stepIndex: number;
	state: TaskState;
	rewardEco: number;
	waitsFor: number[];
	assignee: Person | null;
}

export interface TaskDetail extends TaskCard {
	descriptionMd: string;
	deliverable: string;
	group: { id: string; title: string; bonusEco: number; steps: StepSummary[] } | null;
	proofs: ProofView[];
	reviews: ReviewView[];
	comments: CommentView[];
	history: HistoryItem[];
	/** Who boosted it, one entry per person. */
	boosters: { person: Person; eco: number }[];
	/** Why it was cancelled, by whom, and how much boosted ECO went back, when it was. */
	cancel: { reason: string | null; byCreator: boolean; boostsReturned: number } | null;
	/** The approval that finished it. */
	approval: {
		reviewer: Person | null;
		at: string;
		/** What Offcoin paid for it, on tasks imported from Puckstack. */
		paidEco?: number;
	} | null;
}

export interface ViewerSummary {
	id: string;
	name: string;
	role: Role;
	level: number;
	xp: number;
	inProgress: number;
	canCreate: boolean;
	canPostSteps: boolean;
	canManage: boolean;
}

export interface LeaderRow {
	userId: string;
	name: string;
	avatar: string | null;
	xp: number;
	rank: number;
}

export function isGroupCard(item: TaskCard | GroupCard): item is GroupCard {
	return 'steps' in item;
}
