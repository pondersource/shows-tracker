# Shows Tracker

Keep track of the shows you watch, episode by episode.

This is a Ponder Source fork of [Shows Tracker](https://github.com/NoelDeMartin/shows-tracker)
by [Noel De Martin](https://noeldemartin.com), created with [AerogelJS](https://aerogel.js.org).
You can use it without an account. To keep your shows in your own storage and
see them on your other devices, connect it with the widget at the bottom of
the page: remoteStorage, a Solid Pod, or another storage in its list.

Shows and episodes come from [The Movie Database](https://www.themoviedb.org) (TMDB).
This product uses the TMDB API but is not endorsed or certified by TMDB.

## Development

```sh
pnpm install --frozen-lockfile
cp .env.example .env # optional, for a TMDB API key
pnpm dev
```

The checks and how the storage works are in [APP_NOTES.md](APP_NOTES.md).
Licenses of the included parts are in [REDISTRIBUTION.md](REDISTRIBUTION.md).
