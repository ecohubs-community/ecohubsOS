# sv

Everything you need to build a Svelte project, powered by [`sv`](https://github.com/sveltejs/cli).

## Creating a project

If you're seeing this, you've probably already done this step. Congrats!

```sh
# create a new project in the current directory
npx sv create

# create a new project in my-app
npx sv create my-app
```

## Developing

Once you've created a project and installed dependencies with `npm install` (or `pnpm install` or `yarn`), start a development server:

```sh
npm run dev

# or start the server and open the app in a new browser tab
npm run dev -- --open
```

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.

## Deploying

Production runs on the Plesk server under Passenger. **A push to `main` deploys
itself**, usually within a minute:

1. A GitHub webhook tells Plesk about the push.
2. Plesk pulls `main` into `/var/www/vhosts/ecohubs.community/os.ecohubs.community`.
3. Plesk's deployment action runs [`scripts/deploy.sh`](scripts/deploy.sh):
   it installs dependencies, builds into `build-next/`, moves that build into
   `build/` with [`scripts/publish-build.mjs`](scripts/publish-build.mjs), then
   touches `tmp/restart.txt`.

Pushes to other branches also reach Plesk, but the script sees that `main`
hasn't moved and does nothing. If install or build fails, `build/` is not
touched and the previous version keeps running.

**Never build straight into `build/` on the server.** That includes Plesk: under
**Node.js → Deployment → Deployment Steps**, "Install dependencies" and "Run the
build script" must stay off, or Plesk builds again right after the script and the
app goes down for some seconds. The old process answers
for some more seconds after a deploy and loads its code piece by piece, so it
breaks when those files disappear. For the same reason `build/` keeps the hashed
files of the last ten builds, which also keeps tabs opened before a deploy
working. The lists are in `tmp/builds/`.

**Secrets are read at runtime** from `$env/dynamic/private`. ESLint refuses
`$env/static/private`, because it writes the value into the build. So every
setting the app needs, including all `SMTP_*` and `EMAIL_FROM*` ones, has to be
in the domain's **Node.js** settings in Plesk; the server's own settings file is
only read by scripts and the build. `build/` is
also the domain's web folder, so nginx has to answer 404 for `/server/` and for
`index.js`, `handler.js`, `env.js` and `shims.js` at the top level. That rule is
in the same place as the one for the videos below.

- **Log:** `logs/deploy.log` in the app folder. Plesk also shows the last run
  under the domain's **Git** page.
- **Rebuild by hand** (as the site user, in the app folder):
  `FORCE=1 bash scripts/deploy.sh`
- **Database migrations are not automatic.** Apply them by hand with
  `sqlite3 -bail` (see the header of `drizzle/0002_*.sql`) **before** pushing
  the code that needs them.
- `.env`, `local.db` and `data/` live only on the server and are never
  touched by a deploy.

## Wayfinder videos

The Wayfinder's video files are **not in git** (`/static/videos/` is ignored) and
are **not part of the build**. In production nginx serves them straight from the
app's persistent data folder:

```
/var/www/vhosts/ecohubs.community/os.ecohubs.community/data/videos/wayfinder/
```

The rule lives in Plesk under the domain's **Apache & nginx Settings → Additional
nginx directives** (on disk:
`/var/www/vhosts/system/os.ecohubs.community/conf/vhost_nginx.conf`):

```nginx
location ^~ /videos/wayfinder/ {
    alias /var/www/vhosts/ecohubs.community/os.ecohubs.community/data/videos/wayfinder/;
    add_header Cache-Control "public, max-age=86400";
    access_log off;
}
```

**Adding or replacing a video** is a manual step alongside the code change:

1. Add the entry to `src/lib/wayfinder/videos.ts` with `src: '/videos/wayfinder/<name>.mp4'`.
2. Copy the file into the folder above and give it to the site user
   (`chown ecohubs.community_0muykda3vgy:psacln <name>.mp4`).
3. Check that `curl -I https://os.ecohubs.community/videos/wayfinder/<name>.mp4` returns `200`.

Browsers cache these files for a day, so a changed video should get a new file
name instead of overwriting the old one. For local development, put the files in
`static/videos/wayfinder/`.

## Safe onboarding roles

This app supports two Safe onboarding modes:

- Owner (signer): proposes an on-chain `addOwner` transaction to the configured Safe
- Proposer: registers the user wallet as a Safe delegate (can propose transactions, cannot confirm/execute)

Configure the default behavior with:

- `SAFE_ONBOARDING_ROLE=owner|proposer`
- `SAFE_DELEGATOR_PRIVATE_KEY` (recommended): an EOA that can sign delegate registrations

## Voting

Voting now happens inside ecohubsOS via the internal "Voting" app. There is no
external Snapshot dependency: proposals, votes, and results are stored in the
local SQLite database (see `proposals` / `proposal_votes` tables). Voting is
open to any authenticated user; authoring a new proposal requires Offcoin
Level 3 or higher.
