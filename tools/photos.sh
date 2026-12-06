#!/bin/bash
# Prepare photographs for an HHLS edition (macOS, uses the built-in `sips`).
#
# Usage: tools/photos.sh <destination-dir> <photo> [photo ...]
#
# For every photo (HEIC, PNG, JPEG ...) writes:
#   <destination-dir>/<name>.jpg        web size, 2000px long edge
#   <destination-dir>/<name>-thumb.jpg  thumbnail, 720px long edge
# Originals are never modified.
set -euo pipefail

dest="$1"; shift
mkdir -p "$dest"
for src in "$@"; do
  name="$(basename "${src%.*}" | tr '[:upper:] ' '[:lower:]-')"
  sips -s format jpeg -s formatOptions 82 -Z 2000 "$src" --out "$dest/$name.jpg" >/dev/null
  sips -s format jpeg -s formatOptions 76 -Z 720 "$src" --out "$dest/$name-thumb.jpg" >/dev/null
  echo "$dest/$name.jpg"
done
