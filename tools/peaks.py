#!/usr/bin/env python3
"""Generate waveform peak data for an HHLS edition.

Usage: python3 tools/peaks.py <audio-file> <out.json> [bars]

Decodes the audio with ffmpeg to mono 16-bit PCM and writes a JSON file
holding `bars` peak values between 0 and 1, plus the duration in seconds.
Standard library only.
"""
import array
import json
import subprocess
import sys

RATE = 8000


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    src, out = sys.argv[1], sys.argv[2]
    bars = int(sys.argv[3]) if len(sys.argv) > 3 else 1200

    pcm = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-i", src,
         "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"],
        check=True, stdout=subprocess.PIPE).stdout
    samples = array.array("h")
    samples.frombytes(pcm[: len(pcm) - len(pcm) % 2])
    if sys.byteorder == "big":
        samples.byteswap()

    n = len(samples)
    step = max(1, n // bars)
    peaks = []
    for i in range(bars):
        chunk = samples[i * step:(i + 1) * step]
        peaks.append(max((abs(s) for s in chunk), default=0))
    top = max(peaks) or 1
    data = {
        "duration": round(n / RATE, 3),
        "peaks": [round(p / top, 3) for p in peaks],
    }
    with open(out, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"wrote {out}: {bars} bars, {data['duration']}s")


if __name__ == "__main__":
    main()
