/**
 * Object storage over the S3 API (SeaweedFS on the app server).
 *
 * This file imports nothing from SvelteKit or `$lib`, so the avatar copy script
 * can load it with plain Node. Routes use `$lib/server/storage`, which builds
 * one instance from `$env/dynamic/private` on first use.
 */
import {
	DeleteObjectCommand,
	GetObjectCommand,
	HeadObjectCommand,
	PutObjectCommand,
	S3Client
} from '@aws-sdk/client-s3';

export type StoredObject = {
	body: ReadableStream<Uint8Array>;
	contentType: string | null;
	contentLength: number | null;
};

export type Storage = {
	put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
	/** `null` when nothing is stored under `key`. */
	get(key: string): Promise<StoredObject | null>;
	/** Resolves whether or not `key` existed. */
	delete(key: string): Promise<void>;
	exists(key: string): Promise<boolean>;
};

export type StorageConfig = {
	endpoint: string;
	region: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
};

const VARIABLES = {
	endpoint: 'S3_ENDPOINT',
	region: 'S3_REGION',
	bucket: 'S3_BUCKET',
	accessKeyId: 'S3_ACCESS_KEY_ID',
	secretAccessKey: 'S3_SECRET_ACCESS_KEY'
} as const;

/**
 * Reads the five `S3_*` variables. Throws naming the missing ones — never a
 * value, since the error may end up in a log.
 */
export function readStorageConfig(env: Record<string, string | undefined>): StorageConfig {
	const missing = Object.values(VARIABLES).filter((name) => !env[name]?.trim());
	if (missing.length > 0) {
		throw new Error(`Storage is not configured: ${missing.join(', ')} not set`);
	}
	return {
		endpoint: env[VARIABLES.endpoint]!.trim(),
		region: env[VARIABLES.region]!.trim(),
		bucket: env[VARIABLES.bucket]!.trim(),
		accessKeyId: env[VARIABLES.accessKeyId]!.trim(),
		secretAccessKey: env[VARIABLES.secretAccessKey]!.trim()
	};
}

/** The one method of `S3Client` used here, so a spec can stand in for it. */
export type S3Sender = { send(command: unknown): Promise<unknown> };

function isNotFound(err: unknown): boolean {
	if (!err || typeof err !== 'object') return false;
	const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
	return e.name === 'NoSuchKey' || e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404;
}

export function createS3Storage(config: StorageConfig, client?: S3Sender): Storage {
	const s3: S3Sender =
		client ??
		new S3Client({
			endpoint: config.endpoint,
			region: config.region,
			credentials: {
				accessKeyId: config.accessKeyId,
				secretAccessKey: config.secretAccessKey
			},
			// No bucket subdomains on 127.0.0.1.
			forcePathStyle: true,
			// Recent SDKs add CRC32 checksums by default, which S3-compatible
			// servers don't all accept. Only send them where S3 requires one.
			requestChecksumCalculation: 'WHEN_REQUIRED',
			responseChecksumValidation: 'WHEN_REQUIRED'
		});
	const Bucket = config.bucket;

	return {
		async put(key, bytes, contentType) {
			await s3.send(
				new PutObjectCommand({ Bucket, Key: key, Body: bytes, ContentType: contentType })
			);
		},

		async get(key) {
			let out: {
				Body?: { transformToWebStream(): ReadableStream<Uint8Array> };
				ContentType?: string;
				ContentLength?: number;
			};
			try {
				out = (await s3.send(new GetObjectCommand({ Bucket, Key: key }))) as typeof out;
			} catch (err) {
				if (isNotFound(err)) return null;
				throw err;
			}
			if (!out.Body) return null;
			return {
				body: out.Body.transformToWebStream(),
				contentType: out.ContentType ?? null,
				contentLength: out.ContentLength ?? null
			};
		},

		async delete(key) {
			try {
				await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
			} catch (err) {
				if (!isNotFound(err)) throw err;
			}
		},

		async exists(key) {
			try {
				await s3.send(new HeadObjectCommand({ Bucket, Key: key }));
				return true;
			} catch (err) {
				if (isNotFound(err)) return false;
				throw err;
			}
		}
	};
}
