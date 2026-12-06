#!/bin/bash
# Prepare audio for an HHLS edition (uses ffmpeg).
#
# Usage: tools/audio.sh <edition-dir> <subdir> <audio> [audio ...]
#
# For every file writes:
#   <edition-dir>/assets/audio/<subdir>/<name>.mp3      MP3s are copied untouched,
#                                                       anything else → 320 kbps MP3
#   <edition-dir>/assets/waveform/<subdir>/<name>.json  waveform peaks
# and prints "<name>.mp3<TAB><seconds>" for each. Originals are never modified.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
ed="$1"; sub="$2"; shift 2
adir="$ed/assets/audio/$sub"; wdir="$ed/assets/waveform/$sub"
mkdir -p "$adir" "$wdir"
for src in "$@"; do
  name="$(basename "${src%.*}" | sed 's/ *$//' | tr '[:upper:] ' '[:lower:]-')"
  out="$adir/$name.mp3"
  case "$src" in
    *.mp3|*.MP3) cp "$src" "$out" ;;
    *) ffmpeg -nostdin -v error -y -i "$src" -map_metadata -1 -c:a libmp3lame -b:a 320k "$out" ;;
  esac
  python3 -I "$here/peaks.py" "$out" "$wdir/$name.json" 600 >/dev/null
  secs="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$out")"
  printf '%s.mp3\t%s\n' "$name" "$secs"
done
