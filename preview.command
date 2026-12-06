#!/bin/bash
# Double-click in Finder to preview HHLS locally.
# Starts a small web server in this folder and opens the browser.
# Close this Terminal window (or press Ctrl+C) to stop it.
cd "$(dirname "$0")"
PORT=8642
URL="http://localhost:$PORT/editions/brooke-demo-001/"
echo "HHLS preview: $URL"
(sleep 1 && open "$URL") &
exec python3 tools/serve.py "$PORT"
