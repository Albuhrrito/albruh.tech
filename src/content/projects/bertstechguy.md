---
title: Bert's Tech Guy 2.0
kicker: Windows monitor and optimizer
summary: A Windows task manager that also tells you what could be better and fixes the safe things in one click. Built for people who game and stream on the same PC.
order: 4
year: "2026"
kind: personal
role: Solo developer
stack: [C#, .NET 9, WinUI 3, P/Invoke, ETW, Named-pipe IPC, SQLite, xUnit]
cover:
  src: ./bertstechguy/bertstechguy-01-performance-cores.webp
  alt: "Performance page in dark theme with a graph for each of 24 logical processors and a heat map of the last minute"
gallery:
  - src: ./bertstechguy/bertstechguy-02-home.webp
    alt: "Home page with Boost now, Streaming mode and Clean up, three things that need attention, and live CPU, GPU, memory and temperature gauges"
    caption: "Home: what needs attention right now"
  - src: ./bertstechguy/bertstechguy-03-optimize.webp
    alt: "Optimize page showing 13 of 18 checks passed, with streaming mode, game mode and clean-up"
    caption: "Optimize: every mode reverses itself"
  - src: ./bertstechguy/bertstechguy-04-performance-light.webp
    alt: "Performance page in light theme with a large CPU graph and smaller graphs for memory, disks, network and GPU"
    caption: "Light theme"
  - src: ./bertstechguy/bertstechguy-05-processes.webp
    alt: "Top of the Processes page with apps grouped into rows and CPU, memory, disk, network and GPU columns tinted by use"
    caption: "Processes, grouped by app"
---

It now looks and works like the Windows 11 Task Manager, so there's nothing to learn. Processes are grouped by app, every device gets a live graph, and there are pages for startup apps, services, storage, sensors and network. A history timeline answers "what was running when it got slow?", and Ctrl+K opens a command palette for everything.

When OBS and a game are fighting over the CPU, streaming mode moves background apps out of the way without closing anything. Nothing it does to speed up your PC ends a process. Priority changes are written down first and undone afterward, even if the app crashes, and clean-up deletes only what it showed you.

It runs as two programs: a small tray agent that's always on, and a window that shuts down completely when you close it. In the latest rebuild I cut the agent's idle CPU use by roughly half, to about 0.03% of the whole machine, and 913 automated tests cover the safety rules, process list and history.
