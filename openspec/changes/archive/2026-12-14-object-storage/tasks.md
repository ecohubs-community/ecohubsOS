## 1. Storage module

- [x] 1.1 Add `@aws-sdk/client-s3` as a dependency
- [x] 1.2 `src/lib/server/s3-storage.ts`: `Storage` type, `readStorageConfig(env)` (lists missing names, never values), `createS3Storage(config, client?)` with put/get-as-stream/delete/exists, path-style, checksums `WHEN_REQUIRED`, 404 → `null`/`false`
- [x] 1.3 `src/lib/server/storage.ts`: lazy instance from `$env/dynamic/private`; exports `put`, `get`, `exists`, `delete`
- [x] 1.4 `src/lib/server/test/memory-storage.ts`: in-memory stand-in with the same exports plus a way to read back stored objects
- [x] 1.5 Specs: config errors name missing variables without values; S3 errors mapped (404 → null/false) using a stubbed client send; the stand-in round-trips and handles missing keys
- [x] 1.6 Add the five `S3_*` variables to `.env.example`, empty

## 2. Image header checks

- [x] 2.1 `src/lib/server/image-check.ts`: `inspectImage(bytes)` for JPEG, WebP (VP8, VP8L, VP8X) and PNG, EXIF/XMP detection, truncation-safe
- [x] 2.2 `checkImage(bytes, { types, maxBytes, maxSide })` returning a member-facing message
- [x] 2.3 Specs with hand-built byte fixtures: each WebP flavour's dimensions, JPEG SOF, EXIF in JPEG, XMP in JPEG, EXIF/XMP chunk in WebP, PNG size and eXIf/XMP/text-chunk metadata, EXIF in an appended JPEG image, WebP canvas smaller than its frame, HTML/GIF unrecognised, PNG refused when not in `types`, truncated headers refused, size and dimension limits

## 3. Avatar routes

- [x] 3.0 `src/lib/server/avatars.ts`: the filename pattern, URL prefix, upload policy, key builder and `avatarKeyFromUrl`, shared by the routes and the copy
- [x] 3.1 `POST /api/profile/avatar`: byte checks (ignore declared type), random key `avatars/<hex>.<webp|jpg>`, store → update user → delete old (only for keys matching the pattern); a failed user update deletes the new object; unchanged JSON
- [x] 3.2 `DELETE /api/profile/avatar`: clear `user.avatar`, delete the object
- [x] 3.3 `GET /api/profile/avatar/[filename]`: pattern check, stream from storage, allow-listed content type, `nosniff`, cache header
- [x] 3.4 Route specs against the stand-in and the fixture DB: accept WebP/JPEG with any declared type; refuse HTML, PNG, EXIF, oversize, over-dimension; 401; replace deletes old only after save; storing failure keeps old avatar; foreign avatar value not deleted; DELETE; GET 200 with headers, 400, 404

## 4. Copy script

- [x] 4.1 `src/lib/server/avatar-copy.ts`: `copyAvatars({ dir, storage, referenced, dryRun })` with report (copied, present, skipped with reason, failed, unreferenced, missing); only files some `user.avatar` points at are copied
- [x] 4.2 `scripts/copy-avatars-to-storage.ts`: CLI with `--dry-run` and optional folder argument, reads referenced avatars from `DATABASE_URL` read-only, prints the report, exits non-zero on failures; runs under `node --experimental-strip-types --env-file=.env`
- [x] 4.3 Specs: first run, second run copies nothing, dry run writes nothing, EXIF file skipped, legacy PNG copied as `image/png`, unreferenced file left alone, referenced-but-missing listed, unmatched names ignored, missing folder
- [x] 4.4 Run the CLI by hand under Node 22-compatible type stripping with no S3 settings: it loads (proving the import graph runs outside Vite) and names the missing variables. (No Docker or SeaweedFS here; the real-bucket run happens on the server against a copy of `data/avatars` first, per the deploy steps.)

## 5. Pickers and display

- [x] 5.1 `PhotoField.svelte` and `OnboardingProfileFields.svelte`: fall back to JPEG when WebP encoding returns another type; upload file name matches the type
- [x] 5.2 Svelte autofixer on each changed component
- [x] 5.3 Real-Chromium spec for `scaleImage`: WebP output, no enlarging, JPEG fallback when WebP comes back as PNG, and both outputs pass the server's `checkImage`

## 6. Verify

- [x] 6.1 `pnpm check`, `pnpm test:unit --run`, eslint and prettier on changed files
- [x] 6.2 PR description carries the deploy steps (env lines, dry run, real run, re-run) and the Node version check
