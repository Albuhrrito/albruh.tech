---
title: BertsTechGuy 2.0
kicker: Windows monitor and optimizer
summary: A lightweight, safety-first system monitor for people who game and stream on the same PC, with a tray agent and a WinUI 3 app.
order: 4
year: "2026"
kind: personal
role: Solo developer
stack: [C#, .NET 9, WinUI 3, P/Invoke, ETW, Named-pipe IPC, SQLite, xUnit]
cover:
  src: ./bertstechguy/bertstechguy-01-home.webp
  alt: "BertsTechGuy home screen in dark theme with quick actions, items needing attention and live CPU, GPU, memory and temperature gauges"
gallery:
  - src: ./bertstechguy/bertstechguy-02-performance-cpu-heatmap.webp
    alt: "Performance page with a CPU graph, per-logical-processor graphs and a per-core heatmap"
    caption: "Per-core CPU heatmap"
  - src: ./bertstechguy/bertstechguy-03-optimize-review.webp
    alt: "Optimize page review list with findings ranked by severity, each with a safety badge"
    caption: "PC review with safety badges"
  - src: ./bertstechguy/bertstechguy-04-command-palette.webp
    alt: "Command palette open with suggestion chips over the performance page"
    caption: "Ctrl+K command palette"
  - src: ./bertstechguy/bertstechguy-05-history-timeline.webp
    alt: "History timeline with load and temperature charts and filter chips"
    caption: "History timeline"
---

BertsTechGuy runs as two processes: an always-on tray agent and a WinUI 3 window, talking over a named pipe with binary live channels and JSON requests. It shows live CPU, GPU, memory and temperature tiles, a per-core heatmap, a Task-Manager-style process view that explains why things are running, storage scans, and a history timeline backed by SQLite.

It was designed to be safe first. No optimization ever kills a process; priority changes go through a ledger and are reversed even after a crash; process-ID reuse is guarded by start time; and cleanup deletes only what it listed. A suite of 864 xUnit tests backs it up.
