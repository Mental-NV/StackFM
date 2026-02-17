# StackFM

Simple Spotify-like focus radio app: pick a vibe, then play MP3 files from that vibe folder forever in randomized radio order.

## Tech stack

- Backend: ASP.NET Core Minimal API (`src/StackFM.Web`)
- Frontend: React + TypeScript + Vite (`src/stackfm-client`)
- Single deployable backend serves API + built SPA from `wwwroot`
- No auth, no database

## Repository layout

- `StackFM.sln`
- `src/StackFM.Web/`
- `src/stackfm-client/`
- `src/StackFM.Web/Music/` (server-side MP3 folders by vibe)

## Music setup

Default music root is `./Music` (relative to backend content root). With the provided `dotnet run --project src/StackFM.Web` command, that resolves to `src/StackFM.Web/Music`.

Override with either:

- `STACKFM_MUSIC_ROOT` environment variable, or
- `MusicCatalog:MusicRoot` in `src/StackFM.Web/appsettings.json`

Vibe keys come from folder names. Example:

```text
src/StackFM.Web/Music/
  lofi/
    track-1.mp3
    track-2.mp3
    cover.jpg        (optional)
  focus/
    deep-work.mp3
  future-garage/
    flow.mp3
```

Placeholder vibe folders are included:

- `src/StackFM.Web/Music/lofi/README.txt`
- `src/StackFM.Web/Music/focus/README.txt`
- `src/StackFM.Web/Music/future-garage/README.txt`

Drop your own `.mp3` files there.

## Development

1. Run backend:

```bash
dotnet run --project src/StackFM.Web
```

Backend dev URL is `http://localhost:5000` (see launch settings).

2. In another shell, run frontend:

```bash
cd src/stackfm-client
npm install
npm run dev
```

Frontend dev server runs at `http://localhost:5173` and proxies `/api` to backend.

## Production publish

From repository root:

```bash
dotnet publish src/StackFM.Web -c Release -o ./publish
```

Publish step automatically runs:

- `npm ci`
- `npm run build`

for `src/stackfm-client`, then copies client `dist` files into backend `wwwroot` in the publish output.

Run published app:

```bash
./publish/StackFM.Web
```

Then open `http://localhost:5000/`.

## API summary

- `GET /api/vibes`
- `GET /api/vibes/{vibeKey}/tracks`
- `GET /api/tracks/{id}/stream` (supports HTTP range)
- `GET /api/vibes/{vibeKey}/cover` (optional cover endpoint)

Track IDs are stable across restarts using `base64url(sha256(vibeKey + "/" + fileName))`.

## Quick verification checklist

1. Put at least 3 `.mp3` files in `src/StackFM.Web/Music/lofi`.
2. Start backend + frontend and select `lofi` once.
3. Confirm playback starts and auto-advances forever.
4. Seek in the progress bar to verify range streaming behavior.
5. Publish and run output; confirm `/` serves SPA and `/api/vibes` works on same origin.
