# HHLS — Hill House Listening Sessions

A digital record sleeve: each **edition** is a small static website that plays a mix, shows the cover, the tracklist, the records that were sampled, photos from the session, liner notes and downloads. No accounts, no streaming services, no ads. Hosted for free on GitHub Pages.

First edition: **Brooke Demo** — ATG X WWK8, Hill House Records, `ATG X WWK8 : 120626`.

## Preview on your Mac

Double-click **`preview.command`** in Finder. It starts a local server and opens
`http://localhost:8642/editions/brooke-demo-001/`. Close the Terminal window to stop it.

Or from Terminal:

```sh
cd "HHLS"
python3 tools/serve.py
# open http://localhost:8642/editions/brooke-demo-001/
```

Opening `index.html` directly from Finder will not work: the page loads `edition.json`, which browsers only allow over a server.

## Project layout

```text
HHLS/
  index.html               home page listing every edition
  preview.command          double-click local preview
  templates/edition/       the page template (index.html, liner.css, liner.js)
  tools/
    edition.sh             create an edition / refresh editions from the template
    photos.sh              HEIC/PNG/JPEG → web JPEG + thumbnail (uses macOS sips)
    peaks.py               MP3 → waveform data (uses ffmpeg)
    serve.py               local preview server (supports seeking in audio)
    audio.sh               WAV/MP3 → web MP3 + waveform for playable tracks
  editions/
    brooke-demo-001/
      index.html  liner.css  liner.js     copied from the template
      edition.json                         everything you edit lives here
      assets/
        audio/      the mix, original MP3 quality
        artwork/    cover for the page
        records/    source record photos (+ -thumb.jpg)
        process/    behind-the-sound photos or short videos
        waveform/   peaks.json
        downloads/  files offered for download (cover PNG, PDF, ZIP …)
```

Each edition folder is self-contained: copy it anywhere that serves static files and it works.

## Editing an edition

Everything on the page comes from `edition.json`. Every field is optional — leave one out and that line disappears.

- **release** — title, artist, date, edition, catalog number, short intro.
- **closing** — optional full-width image at the bottom of the page: `{"src", "alt"}`, or `{"images": [...]}` to place several side by side.
- **theme** — `"mode": "light" | "dark" | "auto"` and an `"accent"` colour.
- **sections** — which sections show, in what order:
  `["tracklist", "records", "process", "notes", "downloads"]`.
- **tracklist** — the mix plus the samples. Give any entry a `src` (and `waveform`) and it becomes playable; track 01 loads first. Only the mix shows a download link; add `"download": true` to a sample to offer it too. `tools/audio.sh editions/<slug> samples ~/path/*.wav` prepares the files.
- **records.items** — one entry per record: `artist`, `title`, `label`, `year`, `tracks`, `notes`, and one or more `images`.
- **process.items** — photos (`"type": "image"`) or short clips (`"type": "video"`, optional `poster`) with a `caption`.
- **notes** — liner-note paragraphs and credits.
- **downloads.items** — `label`, `href`, `meta`.

Refresh the browser to see changes.

## Making a new edition

```sh
tools/edition.sh new demo-002
tools/photos.sh editions/demo-002/assets/records ~/path/to/record-photos/*.HEIC
tools/photos.sh editions/demo-002/assets/process ~/path/to/session-photos/*.HEIC
cp ~/path/to/mix.mp3 editions/demo-002/assets/audio/
python3 tools/peaks.py editions/demo-002/assets/audio/mix.mp3 editions/demo-002/assets/waveform/peaks.json
```

Then edit `editions/demo-002/edition.json` and add a link to it in the top-level `index.html`.

After changing anything in `templates/edition/`, run `tools/edition.sh sync` to update every edition.

## File sizes and GitHub

GitHub warns on files over 50 MB and rejects files over 100 MB. A 17-minute 320 kbps MP3 is about 40 MB. Original WAV stems and HEIC photos are kept out of the repo by `.gitignore`. Keep them on your drive.

## Publishing

GitHub Pages is **public hosting**. An unlisted link is not access control: anyone with the URL can listen to and download the music and photos. Only publish editions you are happy to make public.

With Pages enabled on this repo (Settings → Pages → Deploy from branch → `main` / root), editions are live at:

```text
https://darrenalexandercole.github.io/HHLS/editions/<slug>/
```
