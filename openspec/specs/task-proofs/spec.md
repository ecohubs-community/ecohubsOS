# task-proofs Specification

## Purpose

Sending in work (a few words, photos and links), checking it, and asking for changes. Photos are checked by their bytes, stored under the task, and served only to members, and only when a proof lists them.

## Requirements

### Requirement: Sending in work

`POST /api/tasks/[id]/submit` SHALL accept, from the assignee when `availableActions` lists it, a "What did you do?" text of 10–2000 characters, up to 5 links (each `http` or `https`, at most 500 characters) and up to 5 image file names previously uploaded for this task. It SHALL store one `task_proofs` row and move the task to `in_review`. An image name SHALL be accepted only if it matches `[a-z0-9]+\.(webp|jpg)` and the object `tasks/<task id>/<name>` exists in storage.

#### Scenario: Work with a photo and a link

- **WHEN** the assignee sends a text, one uploaded photo and one https link
- **THEN** a proof row lists them and the task waits for a check

#### Scenario: A javascript link is refused

- **WHEN** a link starts with `javascript:`
- **THEN** the server returns 400 and nothing changes

#### Scenario: A file name from another task

- **WHEN** the proof names an image that exists only under another task's folder
- **THEN** the server returns 400

### Requirement: Proof image upload

`POST /api/tasks/[id]/images` SHALL accept one image per request, at most 30 per member per hour, from the current assignee while the task is `taken`, `overdue` or `changes_requested`. It SHALL decide the type from the bytes with `checkImage` (WebP or JPEG only, at most 1 MB, at most 1600 px on each side, no EXIF or XMP), build the key `tasks/<task id>/<random>.webp` or `.jpg` itself, store it with the storage module, and return the file name. The client SHALL never send a path. The browser SHALL shrink each photo before upload (longest side 1600 px, WebP at quality 0.8, JPEG where WebP cannot be encoded, smaller again if still over 1 MB).

#### Scenario: A PNG renamed to .webp

- **WHEN** the assignee uploads PNG bytes with a `.webp` name and `image/webp` type
- **THEN** the server returns 400 saying only WebP or JPEG is accepted

#### Scenario: A photo that still has GPS data

- **WHEN** a JPEG with an EXIF block is uploaded
- **THEN** the server returns 400 and stores nothing

#### Scenario: Someone who is not the assignee

- **WHEN** another member uploads to the task
- **THEN** the server returns 403

### Requirement: Proof image serving

`GET /api/tasks/[id]/images/[file]` SHALL accept only a name matching `[a-z0-9]+\.(webp|jpg)`, SHALL require `task.view`, SHALL serve only a file listed in one of that task's `task_proofs.images`, and SHALL answer with the stored image type, `X-Content-Type-Options: nosniff` and `Cache-Control: private`. Browsers SHALL never read the bucket.

#### Scenario: A file that was uploaded but never sent in

- **WHEN** a viewer asks for an uploaded image no proof lists
- **THEN** the server returns 404

#### Scenario: A traversal attempt

- **WHEN** the file name is `..%2Favatars%2Fx.webp`
- **THEN** the server returns 400

### Requirement: Reviews

A reviewer SHALL be someone with `task.review` (Member role, active) at Level 2 or with the Steward or Admin role, and SHALL never be the task's creator or its assignee. On a task `in_review`, a reviewer SHALL be able to approve (with an optional note) or ask for changes (note required, 1–1000 characters). Each decision SHALL be one `task_reviews` row, unique per proof and reviewer. When approvals on the current proof reach `reviews_required` (1) the task SHALL be `done` and paid. A reviewer who already decided on the current proof SHALL not be offered approve or ask-for-changes again, and SHALL be told their approval counted. Asking for changes SHALL move it to `changes_requested` with `due_at` = now + 7 days and the same assignee.

#### Scenario: The creator cannot approve

- **WHEN** the creator, a Level 3 member, tries to approve work on their own task
- **THEN** the server returns 403

#### Scenario: Asking for changes

- **WHEN** a reviewer asks for changes with a note
- **THEN** the task needs a few changes, the assignee has 7 days, and the note shows in their action box

### Requirement: Steward overrides

A viewer with `task.manage` who is neither the creator nor the assignee SHALL be able to approve a task that is `in_review` or `changes_requested` ("Approve anyway"), which pays as a normal approval. If the steward already decided on that proof, the override SHALL replace their earlier decision.

#### Scenario: A steward overrides their own request for changes

- **WHEN** a steward asked for changes on a proof and later presses Approve anyway on the same proof
- **THEN** their review row for that proof now says approve and the task is done

#### Scenario: Approve anyway after changes were asked for

- **WHEN** a steward approves a task that needs changes
- **THEN** it is done and the assignee is paid against the latest proof
