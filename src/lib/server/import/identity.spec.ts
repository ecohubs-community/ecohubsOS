import { describe, it, expect } from 'vitest';
import { createResolver, puckstackIdFromAliases, type TargetUser } from './identity';

const WS = 'ws-ours';

const users: TargetUser[] = [
	{ id: 'u-p1', email: 'p1@example.com', puckstackUserId: 'P1' },
	{ id: 'u-ana', email: 'ana@example.com', puckstackUserId: null },
	{ id: 'u-linked', email: 'bo@example.com', puckstackUserId: 'P9' },
	{ id: 'u-twin1', email: 'twin@example.com', puckstackUserId: null },
	{ id: 'u-twin2', email: 'Twin@example.com', puckstackUserId: null }
];

const puckstackEmails = new Map([
	['P2', 'Ana@Example.com'],
	['P3', 'bo@example.com'],
	['P4', 'nobody@example.com'],
	['P5', 'twin@example.com']
]);

const resolver = createResolver({ users, workspaceId: WS, puckstackEmails });

describe('resolveAliases', () => {
	it.each([
		{
			name: 'scoped alias for our workspace',
			aliases: [`puckstack:${WS}:P1`],
			expected: { userId: 'u-p1', via: 'puckstack_id', puckstackUserId: 'P1' }
		},
		{
			name: 'legacy alias only',
			aliases: ['email:x@example.com', 'puckstack:P1'],
			expected: { userId: 'u-p1', via: 'puckstack_id', puckstackUserId: 'P1' }
		},
		{
			name: 'scoped alias wins over a legacy one',
			aliases: ['puckstack:P2', `puckstack:${WS}:P1`],
			expected: { userId: 'u-p1', via: 'puckstack_id', puckstackUserId: 'P1' }
		},
		{
			name: 'email fallback, ignoring case',
			aliases: ['puckstack:P2'],
			expected: { userId: 'u-ana', via: 'email', puckstackUserId: 'P2' }
		},
		{
			name: "another workspace's alias",
			aliases: ['puckstack:OTHER:P1'],
			expected: {
				userId: null,
				puckstackUserId: null,
				reason: "Only another workspace's Puckstack alias"
			}
		},
		{
			name: 'no Puckstack alias at all',
			aliases: ['email:x@example.com', 'github:1'],
			expected: { userId: null, puckstackUserId: null, reason: 'No Puckstack alias' }
		},
		{
			name: 'email of someone linked to another Puckstack id',
			aliases: ['puckstack:P3'],
			expected: {
				userId: null,
				puckstackUserId: 'P3',
				reason: 'The user with this email is linked to another Puckstack id'
			}
		},
		{
			name: 'email nobody has',
			aliases: ['puckstack:P4'],
			expected: { userId: null, puckstackUserId: 'P4', reason: 'No user with the Puckstack email' }
		},
		{
			name: 'email shared by two users',
			aliases: ['puckstack:P5'],
			expected: {
				userId: null,
				puckstackUserId: 'P5',
				reason: 'Several users share the Puckstack email'
			}
		},
		{
			name: 'Puckstack has no email for the id',
			aliases: ['puckstack:P6'],
			expected: {
				userId: null,
				puckstackUserId: 'P6',
				reason: 'No user has this Puckstack id, and Puckstack has no email for it'
			}
		}
	])('$name', ({ aliases, expected }) => {
		expect(resolver.resolveAliases(aliases)).toEqual(expected);
	});
});

describe('resolvePuckstackUser', () => {
	it('says when there was no Puckstack database to match by email', () => {
		const bare = createResolver({ users, workspaceId: WS });
		expect(bare.resolvePuckstackUser('P2')).toEqual({
			userId: null,
			puckstackUserId: 'P2',
			reason: 'No user has this Puckstack id (no Puckstack database to match by email)'
		});
	});
});

describe('puckstackIdFromAliases', () => {
	it('ignores malformed aliases', () => {
		expect(puckstackIdFromAliases(['puckstack:', `puckstack:${WS}:`], WS)).toEqual({
			id: null,
			reason: 'No Puckstack alias'
		});
	});
});
