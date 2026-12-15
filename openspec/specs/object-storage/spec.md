# object-storage Specification

## Purpose

The app's one place for uploaded files: a private bucket on SeaweedFS (S3 API on the app server), reached only through `$lib/server/storage`, with an in-memory stand-in for specs.

## Requirements

### Requirement: Storage module operations

The server SHALL expose one storage module, `$lib/server/storage`, with four operations on keys in a single bucket: `put(key, bytes, contentType)`, `get(key)` returning the body as a stream with its content type and length, or `null` when the key does not exist, `delete(key)` which succeeds whether or not the key exists, and `exists(key)` returning a boolean. Callers SHALL NOT talk to the S3 client directly.

#### Scenario: Round trip

- **WHEN** a caller puts bytes under `avatars/abc.webp` with content type `image/webp` and then gets that key
- **THEN** the result streams the same bytes and reports `image/webp` and the byte length

#### Scenario: Missing key

- **WHEN** a caller gets or checks a key that was never written
- **THEN** `get` returns `null` and `exists` returns `false`, without throwing

#### Scenario: Deleting a missing key

- **WHEN** a caller deletes a key that does not exist
- **THEN** the call resolves without error

### Requirement: Configuration from the environment

The S3 implementation SHALL read `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` from the environment, use path-style addressing, and be created on first use rather than at import. If any variable is missing, the first operation SHALL fail with an error that names the missing variables and never their values. `.env.example` SHALL list the five variables with no values.

#### Scenario: Missing configuration

- **WHEN** `S3_BUCKET` and `S3_SECRET_ACCESS_KEY` are unset and a route calls `put`
- **THEN** the call rejects with an error naming `S3_BUCKET` and `S3_SECRET_ACCESS_KEY`, and importing the module beforehand did not throw

### Requirement: In-memory stand-in for specs

The project SHALL provide an in-memory implementation with the same operations and behaviour, so specs can replace `$lib/server/storage` without SeaweedFS.

#### Scenario: Spec replaces the module

- **WHEN** a spec mocks `$lib/server/storage` with the stand-in and calls a route that stores a file
- **THEN** the spec can read the stored bytes and content type back from the stand-in
