---
title: Never Touch Grass
kicker: Unreal Engine 5 parkour game
summary: A first-person parkour game where you're a squirrel. Cross seven back yards to steal your last acorn back from a falcon, then race home over the roofs before your oak comes down.
order: 2
year: "2026"
kind: personal
role: Solo developer
stack: [Unreal Engine 5.8, C++, Nanite, Procedural audio, Python, PowerShell]
cover:
  src: ./never-touch-grass/never-touch-grass-01-way-home.webp
  alt: "First-person view of the squirrel's paws, one holding an acorn, running along a branch through golden autumn leaves"
gallery:
  - src: ./never-touch-grass/never-touch-grass-02-first-leap.webp
    alt: "The squirrel leaping past a fence, paws out, above a vegetable garden"
    caption: "Out of the oak and over the vegetable patch"
  - src: ./never-touch-grass/never-touch-grass-03-falcon-nest.webp
    alt: "The falcon's nest at the end of a high branch, with the neighborhood far below"
    caption: "The falcon's nest, where the acorn is"
  - src: ./never-touch-grass/never-touch-grass-04-falcon-practice.webp
    alt: "Practice mode on a rooftop with a tip about dodging the falcon, overlooking a pool and patio"
    caption: "Practice mode: dodging the falcon"
  - src: ./never-touch-grass/never-touch-grass-05-birthday-yard.webp
    alt: "A back yard set up for a birthday party with balloons, a table and a climbing wall"
    caption: "One of the seven yards"
  - src: ./never-touch-grass/never-touch-grass-06-title.webp
    alt: "Title screen reading Never Touch Grass beside the condemned oak, with Run, Practice, Options and Quit"
    caption: "Title screen"
  - src: ./never-touch-grass/never-touch-grass-07-results.webp
    alt: "Results screen with a time of 39.67 seconds, badges, and a new tree standing where the acorn was planted"
    caption: "Plant the acorn and a new oak grows. This run was played by the test bot"
---

A tree crew is about to cut down your oak, and the falcon that hunts the block has your last acorn. The way out is low, through the neighbors' yards while they garden, grill and throw a birthday party. The way back is high, over roofs, branches and string lights, with the falcon after you and a chainsaw running. At the end you finally get to touch grass.

I rebuilt it from scratch as a first-person game. The squirrel dashes, slides, glides, climbs, runs along walls and grinds on wires, and a slow-motion aim lets you line up a dash in the air. Practice mode lets you drill 11 techniques on any stretch of the course.

The level is written as code, and so are the trees, houses, fences and yards, and every sound and piece of music is synthesized. Most props are CC0 or CC BY models, and the people and dogs come from Microsoft's open-source Rocketbox library. A bot plays the whole route by itself and 126 automated tests check movement, rules and assets, so I know when a change breaks a jump.
