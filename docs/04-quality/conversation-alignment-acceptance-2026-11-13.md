# Conversation narration alignment — Mac acceptance

Date: 2026-11-13. Installed candidate: `/Applications/MaxSocial.app`.

The project conversation now advances from approved full narration to a local subtitle/video
alignment task. Completion adds an immutable revised video for review. “Continue” focuses that
video without creating another narration, task or planning response.

## Actual project result

- Project: `cmwc7hrcr0017w567nstacxss`.
- Approved narration: `cmwezsag6003kw5uyje9monno` (Xiao Fan, continuous full narration).
- Alignment task: `cmwf2gouq0069w5xcy4a1ygte`, completed.
- Revised video: `cmwf2hc3w008tw5xctacoi9w2`, pending review.
- H.264 1920×1080, 30 fps, AAC audio, 130.64 seconds; nondefault Chinese subtitle track.
- 21 aligned SRT cues; exact original text preserved, ordered and within audio duration.
- Six stored output hashes and sizes verified. Source video, original SRT and narration retained.
- Decoded audio correlation against approved MP3: `0.99998917` after AAC encoding.
- Inspected frames across the video; existing GitHub screenshots and burned captions retained.
- Mac UI displayed the new video, loaded playback, and showed its own pending review controls.
- Sending “继续” focused the new video; database still contained exactly one alignment task.

Review exports and `verification.json` are saved locally under
`/Users/admin/Documents/MaxSoicalLocal/review-exports/2026-11-13-ai-top5/`.

## Validation

API, Web and Runtime builds/typechecks and test suites passed. Targeted API/Web/Runtime lint
and `git diff --check` passed. The isolated real-media smoke completed with native local speech,
Whisper word timestamps and FFmpeg, validating approval required, missing Runtime, workspace
isolation, concurrent start deduplication, unclaimed input denial, six immutable artifacts,
exact narration lineage, completed-task reuse and a new video awaiting review.

The alignment uses local ASR word timestamps matched to the original script; it is not a claim
of human-reviewed frame-perfect timing. This project's matching coverage was 74.27%, above the
70% global threshold; per-cue checks also passed. The revised video remains available for human
review. No new TTS request, paid generation or external publishing was performed.
