import { describe, it, expect, vi } from 'vitest';
import {
	DeleteObjectCommand,
	GetObjectCommand,
	HeadObjectCommand,
	PutObjectCommand
} from '@aws-sdk/client-s3';
import { createS3Storage, readStorageConfig, type StorageConfig } from './s3-storage';
import { createMemoryStorage } from './test/memory-storage';

const FULL_ENV = {
	S3_ENDPOINT: 'http://127.0.0.1:8333',
	S3_REGION: 'us-east-1',
	S3_BUCKET: 'ecohubsos',
	S3_ACCESS_KEY_ID: 'key-id-value',
	S3_SECRET_ACCESS_KEY: 'secret-value'
};

const CONFIG: StorageConfig = {
	endpoint: FULL_ENV.S3_ENDPOINT,
	region: FULL_ENV.S3_REGION,
	bucket: FULL_ENV.S3_BUCKET,
	accessKeyId: FULL_ENV.S3_ACCESS_KEY_ID,
	secretAccessKey: FULL_ENV.S3_SECRET_ACCESS_KEY
};

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe('readStorageConfig', () => {
	it('reads all five variables', () => {
		expect(readStorageConfig(FULL_ENV)).toEqual(CONFIG);
	});

	it('names every missing or blank variable and none of the values', () => {
		const run = () =>
			readStorageConfig({ ...FULL_ENV, S3_BUCKET: undefined, S3_SECRET_ACCESS_KEY: '  ' });
		expect(run).toThrow('Storage is not configured: S3_BUCKET, S3_SECRET_ACCESS_KEY not set');
		try {
			run();
		} catch (err) {
			const message = (err as Error).message;
			for (const value of Object.values(FULL_ENV)) expect(message).not.toContain(value);
		}
	});
});

/** A stand-in for S3Client.send that answers per command class. */
function fakeClient(answer: (command: unknown) => unknown) {
	const send = vi.fn(async (command: unknown) => {
		const result = answer(command);
		if (result instanceof Error) throw result;
		return result;
	});
	return { send };
}

function s3Error(name: string, status: number) {
	return Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
}

describe('createS3Storage', () => {
	it('puts with bucket, key, body and content type', async () => {
		const client = fakeClient(() => ({}));
		const bytes = Uint8Array.from([1, 2, 3]);
		await createS3Storage(CONFIG, client).put('avatars/a.webp', bytes, 'image/webp');
		const command = client.send.mock.calls[0][0] as PutObjectCommand;
		expect(command).toBeInstanceOf(PutObjectCommand);
		expect(command.input).toEqual({
			Bucket: 'ecohubsos',
			Key: 'avatars/a.webp',
			Body: bytes,
			ContentType: 'image/webp'
		});
	});

	it('gets the body as a stream with its type and length', async () => {
		const body = new Blob([Uint8Array.from([9, 8, 7])]).stream();
		const client = fakeClient((c) => {
			expect(c).toBeInstanceOf(GetObjectCommand);
			return {
				Body: { transformToWebStream: () => body },
				ContentType: 'image/jpeg',
				ContentLength: 3
			};
		});
		const got = await createS3Storage(CONFIG, client).get('avatars/a.jpg');
		expect(got?.contentType).toBe('image/jpeg');
		expect(got?.contentLength).toBe(3);
		expect(await readAll(got!.body)).toEqual(Uint8Array.from([9, 8, 7]));
	});

	it.each([
		['NoSuchKey', s3Error('NoSuchKey', 404)],
		['NotFound', s3Error('NotFound', 404)],
		['a bare 404', s3Error('UnknownError', 404)]
	])('maps %s to null on get and false on exists', async (_, err) => {
		const storage = createS3Storage(
			CONFIG,
			fakeClient(() => err)
		);
		expect(await storage.get('avatars/x.webp')).toBeNull();
		expect(await storage.exists('avatars/x.webp')).toBe(false);
		await expect(storage.delete('avatars/x.webp')).resolves.toBeUndefined();
	});

	it('reports an existing key', async () => {
		const client = fakeClient((c) => {
			expect(c).toBeInstanceOf(HeadObjectCommand);
			return {};
		});
		expect(await createS3Storage(CONFIG, client).exists('avatars/a.webp')).toBe(true);
	});

	it('deletes with bucket and key', async () => {
		const client = fakeClient(() => ({}));
		await createS3Storage(CONFIG, client).delete('avatars/a.webp');
		const command = client.send.mock.calls[0][0] as DeleteObjectCommand;
		expect(command).toBeInstanceOf(DeleteObjectCommand);
		expect(command.input).toEqual({ Bucket: 'ecohubsos', Key: 'avatars/a.webp' });
	});

	it('lets other errors through', async () => {
		const storage = createS3Storage(
			CONFIG,
			fakeClient(() => s3Error('AccessDenied', 403))
		);
		await expect(storage.get('k')).rejects.toThrow('AccessDenied');
		await expect(storage.exists('k')).rejects.toThrow('AccessDenied');
		await expect(storage.delete('k')).rejects.toThrow('AccessDenied');
		await expect(storage.put('k', new Uint8Array(), 'image/webp')).rejects.toThrow('AccessDenied');
	});
});

describe('the in-memory stand-in', () => {
	it('round-trips bytes and content type', async () => {
		const storage = createMemoryStorage();
		const bytes = Uint8Array.from([1, 2, 3]);
		await storage.put('avatars/a.webp', bytes, 'image/webp');
		bytes[0] = 99; // the caller reusing its buffer doesn't change what was stored
		const got = await storage.get('avatars/a.webp');
		expect(got?.contentType).toBe('image/webp');
		expect(got?.contentLength).toBe(3);
		expect(await readAll(got!.body)).toEqual(Uint8Array.from([1, 2, 3]));
		expect(await storage.exists('avatars/a.webp')).toBe(true);
	});

	it('behaves like S3 for missing keys', async () => {
		const storage = createMemoryStorage();
		expect(await storage.get('nope')).toBeNull();
		expect(await storage.exists('nope')).toBe(false);
		await expect(storage.delete('nope')).resolves.toBeUndefined();
	});
});
