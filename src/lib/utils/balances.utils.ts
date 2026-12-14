/**
 * XP → level arithmetic.
 *
 * A level is awarded every time XP crosses `100 × level²` — Offcoin's curve,
 * kept unchanged so nobody's level moved when balances came home to the local
 * ledger. The bands are
 * 0–100, 100–400, 400–900, 900–1600 … Each band is wider than the last, which is
 * exactly why progress has to be measured *inside* the band: a member on 1028 XP
 * is 18% of the way to level 4, not 64%, and not 100%.
 *
 * Level is never stored: {@link getLevel} computes it from the ledger's XP, and
 * {@link toBalances} bundles everything a display needs.
 */

/** XP at which `level` begins. Level 0 starts at 0. */
export function xpForLevel(level: number): number {
	if (!Number.isFinite(level) || level <= 0) return 0;
	return 100 * Math.floor(level) ** 2;
}

/** The level `xp` earns: floor(√(XP / 100)). */
export function getLevel(xp: number): number {
	if (!Number.isFinite(xp) || xp <= 0) return 0;
	return Math.floor(Math.sqrt(xp) / 10);
}

export interface LevelProgress {
	level: number;
	/** XP at which the current level began. */
	levelStartXp: number;
	/** XP at which the next level begins. */
	nextLevelXp: number;
	/** Width of the current band — the denominator a member should see. */
	levelSpan: number;
	/** How far into the band they are, clamped to the band. */
	xpIntoLevel: number;
	/** What is left of the band. */
	xpToNextLevel: number;
	/** 0–100, rounded. Safe to use directly as a bar width. */
	percent: number;
}

/**
 * Where a member sits within their current level.
 *
 * `level` is optional and only picks the band; if it ever disagrees with `xp`
 * the position is clamped into that band rather than allowed to run negative
 * or past the end, so a mismatch shows as a full or empty bar — never as a
 * broken one.
 */
export function levelProgress(xp: number, level?: number): LevelProgress {
	const safeXp = Number.isFinite(xp) && xp > 0 ? xp : 0;
	const resolvedLevel =
		level !== undefined && Number.isFinite(level) && level >= 0
			? Math.floor(level)
			: getLevel(safeXp);

	const levelStartXp = xpForLevel(resolvedLevel);
	const nextLevelXp = xpForLevel(resolvedLevel + 1);
	const levelSpan = nextLevelXp - levelStartXp;

	const xpIntoLevel = Math.min(Math.max(safeXp - levelStartXp, 0), levelSpan);
	const xpToNextLevel = levelSpan - xpIntoLevel;

	return {
		level: resolvedLevel,
		levelStartXp,
		nextLevelXp,
		levelSpan,
		xpIntoLevel,
		xpToNextLevel,
		percent: levelSpan > 0 ? Math.round((xpIntoLevel / levelSpan) * 100) : 0
	};
}

export interface Balances {
	eco: number;
	xp: number;
	level: number;
	progress: LevelProgress;
}

/**
 * Everything a display needs from a member's cached totals. Pure, so a page
 * that already holds the user row costs no extra query; the server's
 * `balances(userId)` is the same thing with the read included.
 */
export function toBalances(row: { eco: number | null; xp: number | null }): Balances {
	const eco = row.eco ?? 0;
	const xp = row.xp ?? 0;
	const progress = levelProgress(xp);
	return { eco, xp, level: progress.level, progress };
}
