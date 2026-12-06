#!/bin/bash
# Create an edition, or refresh an existing one with the latest template.
#
#   tools/edition.sh new  <slug>   copy the template into editions/<slug>/
#   tools/edition.sh sync [slug]   re-copy index.html, liner.css, liner.js
#                                  into one edition (or all of them)
#
# Each edition keeps its own copy of the page files so it stays a portable,
# self-contained static site. edition.json and assets/ are never touched.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
tpl="$root/templates/edition"
files=(index.html liner.css liner.js)

case "${1:-}" in
  new)
    slug="${2:?usage: tools/edition.sh new <slug>}"
    dest="$root/editions/$slug"
    [ -e "$dest" ] && { echo "editions/$slug already exists" >&2; exit 1; }
    mkdir -p "$dest"/assets/{audio,artwork,records,process,waveform,downloads}
    for f in "${files[@]}"; do cp "$tpl/$f" "$dest/"; done
    cp "$root/editions/brooke-demo-001/edition.json" "$dest/edition.json"
    echo "Created editions/$slug — edit edition.json and add media to assets/."
    ;;
  sync)
    if [ -n "${2:-}" ]; then dirs=("$root/editions/$2"); else dirs=("$root"/editions/*/); fi
    for d in "${dirs[@]}"; do
      for f in "${files[@]}"; do cp "$tpl/$f" "$d/"; done
      echo "synced $(basename "$d")"
    done
    ;;
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
