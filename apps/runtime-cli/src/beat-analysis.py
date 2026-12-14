#!/usr/bin/env python3
"""Optional librosa-powered BPM & beat-grid extractor for custom BGM tracks.

Prints compact JSON to stdout:
  {"available": true, "bpm": 120.0, "beats": [0.46, 0.96, ...]}
or when librosa is not installed:
  {"available": false, "reason": "librosa_not_installed"}
"""
from __future__ import annotations

import json
import sys


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"available": False, "reason": "missing_audio_path"}))
        return 0
    audio_path = sys.argv[1]
    max_duration = float(sys.argv[2]) if len(sys.argv) >= 3 else 180.0
    try:
        import librosa  # type: ignore
    except Exception:
        print(json.dumps({"available": False, "reason": "librosa_not_installed"}))
        return 0

    try:
        y, sr = librosa.load(audio_path, sr=22050, mono=True, duration=max_duration)
        if y.size == 0:
            print(json.dumps({"available": True, "bpm": 0.0, "beats": []}))
            return 0
        tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
        bpm = float(tempo[0]) if hasattr(tempo, "__len__") else float(tempo)
        beat_times = librosa.frames_to_time(beat_frames, sr=sr)
        beats = [round(float(t), 3) for t in beat_times if float(t) >= 0.0]
        print(json.dumps({"available": True, "bpm": round(bpm, 2), "beats": beats}))
    except Exception as exc:
        print(json.dumps({"available": False, "reason": str(exc)[:160]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
