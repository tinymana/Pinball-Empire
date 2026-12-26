# Pinball Empire

A 3D pinball simulator for the browser, by Tiny Mana Studios. The first table is **Golden Metropolis**.

- Website: `index.html`
- Game: `play.html`

## Play it locally

```
npm install
npm run dev
```

Open the address it prints. Add `play.html` to go straight to the game.

## Put it online with GitHub Pages

The finished build is kept in `docs/`.

1. Run `npm run build` after any change, then commit and push.
2. On GitHub, open **Settings**, then **Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/docs`.

## Controls

| | Keyboard | Touch | Controller |
|---|---|---|---|
| Flippers | Left and right Shift, or Z and / | Left and right side of the screen | LB and RB |
| Plunger | Hold Space, let go | Pull down, let go | Right stick |
| Nudge | A, D, W | Arrow buttons at the edges | Left stick |
| Change next mission | E | Tap the objective | A |
| Camera | C | Camera button | Y |
| Pause | Escape | Pause button | Start |

F2 opens the developer overlay: collision shapes, ball speed and spin, contacts, frame rate and table events.

## How the code is laid out

| Folder | What's in it |
|---|---|
| `src/physics` | The ball, flippers, ramps and collisions. Knows nothing about scoring or graphics. |
| `src/game` | Players, balls, ball save, tilt, bonus and ball search. Works with any table. |
| `src/tables/golden-metropolis` | This table's layout, rules, missions, moving parts, artwork and 3D model |
| `src/render` | Three.js stage, cameras, materials, playfield lights, score display |
| `src/core` | Controls, sound, music and saves |
| `src/ui` | Menus, on-screen display and settings |
| `src/site` | The website |
| `tests` | Physics, rules, full simulated games and save files |
| `art/source` | The original supplied artwork, untouched |

To add a table, make a folder beside `golden-metropolis` with its own layout, rules and scene. The physics and game code don't change.

`npm test` runs the test suite. See [DEVELOPMENT.md](DEVELOPMENT.md) for what's done and what's next.
