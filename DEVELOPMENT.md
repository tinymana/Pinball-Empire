# Development log

## Where things stand (26 December 2026)

| Phase | State |
|---|---|
| 1. Core pinball | Done, except the cinematic replay camera |
| 2. Table depth: missions, drawbridge, locks, jackpots, wizard mode | Done |
| 3. Arcade career | Not started. Next up |
| 4. Dragon's Keep and the space table | Not started. Artwork is in `art/source` |
| 5. Competitive career | Not started |
| 6. Restoration | Not started. Flippers already have an adjustable strength for worn coils |
| 7. Adventure mode | Not started |
| 8. Workshop | Not started. Table layouts are already plain data |
| 9. Expansion | Not started |

The menu only shows what works.

## Working now

**Physics.** Custom engine at a fixed 2,000 steps a second, separate from the frame rate. 27 mm, 80 g ball with spin, rolling resistance, speed-dependent rebound and contact friction. Flippers are rigid bodies driven by a coil with current rise, back-EMF, an end-of-stroke switch and a return spring. Ramps and wireforms are real 3D channels: a ball that's too slow rolls back out. Scoops are holes the ball falls into. Nudging moves a sprung cabinet, and a tilt bob hangs inside it.

**Table.** Twin ramps with wireform returns, two orbits, spinner, drawbridge, bank vault, railway station scoop, four drop targets, three-target power bank, four top lanes, three bumpers, slingshots, kickback, and a lift that feeds a skyway.

**Rules.** Skill shot and super skill shot, combos, bonus multiplier, seven missions, two-ball locks into three-ball Vault Multiball, five-ball Empire Night, extra balls, ball save, tilt, slam tilt, ball search. One to four players, each with their own progress and locks.

**Presentation.** Five cameras plus a free look while paused, 2048 x 4096 table artwork drawn at the screen's full resolution with a sharpening pass, reflections, shadows, bloom, three quality levels (Auto gives up effects before sharpness, and undoes a step that doesn't help), synthesised sound and music, portrait and landscape layouts.

**Saves.** IndexedDB with a backup copy, versioned migration, and export and import.

## Test results

`npm test`: 26 tests, all passing. They cover:

- 400 rounds of three balls fired around at the speed limit, with none escaping
- Identical results however the steps are grouped
- Traps, live catches, dead bounces and flipper timing
- Every major shot made from a trapped ball by timing alone, from both flippers
- 24 full simulated games (90 balls), averaging 45 seconds a ball, with no ball search needed
- All seven missions finished in order, Empire Night with five balls, vault multiball, tilt, ball save, separate locks per player
- Damaged and outdated save files

Touch, keyboard, controller, pausing, game over and score saving were checked in Chrome with simulated input. All cameras were checked by eye at phone, square, landscape phone and desktop sizes.

### Bugs found by testing and fixed

- Balls leaving the lift stalled on the way up the right ramp and rolled back out of its entrance. The skyway now joins at the ramp's peak.
- On-screen buttons ignored taps on touch screens.
- A ball could rest on top of the outer lane wall.
- The low camera broke on wide screens.

## Known gaps

- Frame rate hasn't been measured on a real phone. Testing so far ran without a graphics card.
- Controllers were tested with simulated input, not real Xbox or PlayStation hardware.
- Cinematic replay camera, match award and special award aren't built.
- No announcer voice yet.
- Online leaderboards aren't built, so high scores stay on the device.
- iPhones don't let web pages vibrate, so that setting only appears where it works.

## Next milestone: Phase 3, arcade career

1. A leased storefront with one used machine and $5,000
2. Customers who walk in, choose a machine, play and leave
3. Pricing, rent, repairs and daily books
4. Buying and placing more machines
