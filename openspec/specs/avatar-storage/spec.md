# avatar-storage Specification

## Purpose

Member avatars live in object storage under `avatars/`. Uploads are checked by their bytes (type, size, dimensions, no EXIF/XMP), served back through the app, and existing files are copied over by a one-off script.

## Requirements

### Requirement: Avatar upload checks the bytes

`POST /api/profile/avatar` SHALL decide the file type from the file's first bytes and ignore the declared type and file name. It SHALL accept only WebP and JPEG, at most 2 MB, at most 1600 px wide and 1600 px high, and SHALL refuse a file that carries EXIF or XMP metadata. Each refusal SHALL be a 400 with a message the member can act on, and nothing SHALL be stored or changed.

#### Scenario: A WebP declared as anything

- **WHEN** a signed-in member uploads a valid 512×512 WebP declared as `application/octet-stream`
- **THEN** it is stored and the response is `{ success: true, avatarUrl }`

#### Scenario: Bytes that are not an image

- **WHEN** a member uploads an HTML file declared as `image/webp`
- **THEN** the response is 400 and storage and the member's `avatar` are unchanged

#### Scenario: PNG refused

- **WHEN** a member uploads a valid PNG
- **THEN** the response is 400 saying only WebP or JPEG is accepted

#### Scenario: Photo metadata refused

- **WHEN** a member uploads a JPEG with an EXIF segment, or a WebP with an `EXIF` or `XMP ` chunk
- **THEN** the response is 400 saying the photo still carries metadata

#### Scenario: Too large

- **WHEN** a member uploads a file over 2 MB, or an image wider or higher than 1600 px
- **THEN** the response is 400 naming the limit

#### Scenario: Truncated header

- **WHEN** a member uploads a file whose WebP or JPEG header ends before the dimensions
- **THEN** the response is 400 and nothing is stored

#### Scenario: Not signed in

- **WHEN** a request without a session posts or deletes an avatar
- **THEN** the response is 401

### Requirement: Avatar keys and URLs

The server SHALL build every key itself as `avatars/<16 random hex>.webp` for WebP and `avatars/<16 random hex>.jpg` for JPEG; the client never names a key. The stored URL SHALL stay `/api/profile/avatar/<file>`, and the JSON shapes of POST and DELETE SHALL stay unchanged.

#### Scenario: Replacing an avatar

- **WHEN** a member with avatar `/api/profile/avatar/aaaaaaaaaaaaaaaa.webp` uploads a new one
- **THEN** the new object is stored, `user.avatar` points at the new URL, and only then is `avatars/aaaaaaaaaaaaaaaa.webp` deleted

#### Scenario: Storing fails

- **WHEN** storage rejects the new object
- **THEN** the response is 500, `user.avatar` still points at the old URL, and the old object is still there

#### Scenario: Removing an avatar

- **WHEN** a member deletes their avatar
- **THEN** `user.avatar` becomes `null` and the object is deleted

#### Scenario: A stored value that is not ours

- **WHEN** `user.avatar` holds a value that is not exactly `/api/profile/avatar/<16 hex>.<webp|png|jpg|jpeg>` (an outside URL, a bare file name, a path with `..`)
- **THEN** no storage key is deleted for it

### Requirement: Serving avatars from storage

`GET /api/profile/avatar/[filename]` SHALL accept only names matching `^[a-f0-9]{16}\.(webp|png|jpg|jpeg)$`, read `avatars/<filename>` from storage, and stream it with its stored content type when that is `image/webp`, `image/jpeg` or `image/png` (otherwise `application/octet-stream`), `X-Content-Type-Options: nosniff`, and `Cache-Control: public, max-age=86400, immutable`. Browsers SHALL never read the bucket directly.

#### Scenario: Existing avatar

- **WHEN** someone requests `/api/profile/avatar/<file>` for a stored avatar
- **THEN** the response is 200 with the object's bytes and the headers above

#### Scenario: Unknown or invalid name

- **WHEN** the name does not match the pattern, or no object exists for it
- **THEN** the response is 400 or 404 respectively

### Requirement: Copying existing avatars

`scripts/copy-avatars-to-storage.ts` SHALL copy each file in `data/avatars` whose name matches the serving pattern and that some member's `user.avatar` points at to `avatars/<name>`, with the content type taken from its bytes. It SHALL skip files already present in the bucket, so a second run copies nothing. `--dry-run` SHALL report what would be copied without writing. Files SHALL pass the upload checks, except that PNG is also accepted (earlier uploads from older Safari); files that fail SHALL be skipped and listed, not copied. It SHALL print a summary of copied, already present, skipped, failed and unused files, and list avatars members point at that are in neither the folder nor the bucket, and exit non-zero if any copy failed.

#### Scenario: First run

- **WHEN** the script runs against a folder of three valid avatars and an empty bucket
- **THEN** it copies all three and reports 3 copied

#### Scenario: Second run

- **WHEN** it runs again
- **THEN** it copies nothing and reports 3 already present

#### Scenario: Dry run

- **WHEN** it runs with `--dry-run` against an empty bucket
- **THEN** it reports 3 to copy and the bucket stays empty

#### Scenario: A file with EXIF

- **WHEN** one file carries EXIF
- **THEN** it is not copied and the report lists it with the reason

#### Scenario: A file no member points at

- **WHEN** a member removed their photo after the deploy, so the bucket copy is gone but the old file is still in the folder
- **THEN** the script leaves it alone and reports it as not used, so the photo is not published again

#### Scenario: A legacy PNG named .webp

- **WHEN** `aaaaaaaaaaaaaaaa.webp` holds PNG bytes without metadata
- **THEN** it is copied to `avatars/aaaaaaaaaaaaaaaa.webp` with content type `image/png`

### Requirement: Pickers send what the server accepts

The avatar pickers (profile editor and onboarding) SHALL send WebP, and fall back to JPEG when the browser's canvas cannot encode WebP.

#### Scenario: Browser without WebP encoding

- **WHEN** the canvas returns a PNG for a WebP request
- **THEN** the picker re-encodes as JPEG and uploads that

#### Scenario: Safari adds EXIF of its own

- **WHEN** the browser's JPEG encoder writes an EXIF block into the re-encoded photo
- **THEN** the picker removes it before uploading, and the server accepts the photo
