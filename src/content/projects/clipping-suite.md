---
title: Stream Clipping Suite
kicker: Agentic highlights to vertical shorts
summary: Three generations of a local-first tool that finds the best moments in a stream recording and turns them into captioned vertical clips.
order: 3
year: "2026"
kind: personal
role: Solo developer
stack: [Python, FastAPI, React 19, TypeScript, FFmpeg, Whisper, Claude API, SQLite, Playwright]
cover:
  src: ./clipping-suite/clipping-suite-03-timeline-editor.webp
  alt: "Timeline editor in 9:16 preview with a facecam-over-gameplay layout, video and audio lanes and a sequence panel"
gallery:
  - src: ./clipping-suite/clipping-suite-02-review-queue.webp
    alt: "Review queue of highlight candidates ranked by score, each with a plain-language reason"
    caption: "Ranked review queue with reasons"
  - src: ./clipping-suite/clipping-suite-01-library.webp
    alt: "Recordings library with thumbnails, pipeline progress and a recording detail panel"
    caption: "Recordings library and pipeline stages"
  - src: ./clipping-suite/clipping-suite-04-auto-clips.webp
    alt: "Six auto-generated vertical draft clips with rank, score and detection reason"
    caption: "Auto-generated vertical drafts"
  - src: ./clipping-suite/clipping-suite-05-publisher.webp
    alt: "Post editor with a vertical export preview and a draft that needs explicit approval before upload"
    caption: "Publisher: nothing posts without approval"
---

The suite started as BruhClips, an agentic pipeline: chat rate, emote bursts, audio loudness, speech and motion surface highlight candidates; only those windows are transcribed locally; and LLM agents for scouting, editing, captioning and validation each run behind a budget gate, schema validation and a deterministic fallback. Nothing is published without a dated approval.

Clippy rebuilt it as a local-first editor: OBS import with proxies, thumbnails and waveforms, a ranked review queue that explains every pick, and a full timeline editor with drag-trim, split, ripple delete, snapping, undo and a 9:16 facecam-over-gameplay layout. GPU export is verified frame by frame, and an end-to-end Playwright suite guards the contracts between backend and frontend.

ClippyV2 is the simpler daily driver: spotters log moments, a Sync step cuts vertical clips from the recording with voice captions, and a small desktop library handles trim, re-cut and reject.
