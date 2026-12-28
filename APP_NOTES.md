# Notes on Shows Tracker

What is specific to this app. The rules that all our forks share are in
[AGENTS.md](AGENTS.md).

- **Upstream:** [NoelDeMartin/shows-tracker](https://github.com/NoelDeMartin/shows-tracker),
  which its author calls a personal app, without guarantees
- **Branch:** work from `soukai-bis`, a full rewrite that upstream publishes
  its live site from. `main` is the older version.

## Checks

Use the Node.js version in `.node-version`, pnpm 11.5 and
`pnpm install --frozen-lockfile`.

- `pnpm exec vp check` for formatting and lint
- `pnpm run type-check`
- `pnpm exec vp test`
- `pnpm build`
- `pnpm e2e:test:chromium` for the browser tests, which start a Solid server.
  `sync.spec.ts` uses the real rs.js with it, and `storage.spec.ts` replaces
  rs.js with [e2e/rs-stub](e2e/rs-stub/README.md)
- `pnpm exec playwright test storage.spec.ts` for only the tests without a
  storage server, while `pnpm e2e:serve-app` runs

## Storage

- Shows are always kept in the browser (IndexedDB), also without an account.
  Aerogel's local-first plugin uploads and syncs them.
- `src/storage/index.ts` connects the remoteStorage widget with `connectApp`
  from our [data modules](https://github.com/pondersource/data-modules), and
  gives the connected storage to Aerogel as if it were a Solid account. It
  replaces Aerogel's own Solid login.
- On a Solid Pod, the app reads and writes the same documents as upstream. In
  every other storage, the data module keeps those documents in the folder
  `shows-tracker`.
- `src/storage/pod.ts` adds what the data module's Pod lacks: a profile that
  Aerogel accepts, and folder listings with modification dates. Without the
  dates, each sync reads every episode again.
- The scripts in `src/assets/public/storage/` are built elsewhere. Their
  sources and checksums are in `vendor.json` there. Don't edit or format them.

## The Movie Database (TMDB)

Search and import need a TMDB API key, sent straight from the browser. A build
can include one with `VITE_TMDB_API_KEY`, and anyone can then read it in the
published files. Without it, the app asks each person for their own key and
keeps it in that browser. Never use the upstream author's key.

## Publishing

`.github/workflows/pages.yml` publishes `soukai-bis` to
shows-tracker.pondersource.com with GitHub Pages. The repository secret
`TMDB_API_KEY` is optional. The workflow also builds the Atomic SDK, which the
widget loads only when someone connects Atomic.
