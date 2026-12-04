# Abyss Route: Submarine Navigation with A* (CS5800 Final Project)

Pilot a submarine through a dark, procedurally generated seabed and deliver cargo to a drop-off point. **A\* search** plans the route in real time, and every part of the algorithm is visible and adjustable from the cockpit: the cost function, the heuristic h, the expanded nodes, and the true lowest cost h\*.

## Running it

Open [`index.html`](index.html) in **Chrome or Edge**. The game needs WebGPU. There is nothing to install, and it works offline.

## How to play

- The world is divided into 3 m cubic cells (40 × 14 × 36). The submarine sits in one cell and faces north, east, south or west.
- `←` `→` turn 90° and **cost no fuel**. `↑` moves forward one cell, and `E` / `Q` move up / down one cell.
- Fuel per move: 1 normally, **0.5 with the current, 2 against it**, plus 1 when entering a kelp forest.
- Each time you enter a cell covered by **sonar**, you are detected once. The mission fails after 3 detections or when you run out of fuel.
- The **golden beacons** outside the porthole are the route A\* found. They get dimmer further ahead and larger at turns. Press `Space` to take the advised next step.

## The search problem

| | |
|---|---|
| State | The submarine's cell. Heading is left out because turning is free. |
| Neighbours | 6-connected: east, west, north, south, up, down. Rock and shipwreck cells are blocked. |
| Step cost | `fuel(a→b) + w × [b is covered by sonar]`, with the sonar weight w set from 0 to 8 by a dial |
| h: Safe | `0.5 × Manhattan distance`. Every step costs at least 0.5, so this **never overestimates**: it is admissible and consistent, and A\* returns an optimal route. |
| h: Bold | `2 × Manhattan distance`. It can overestimate, so A\* expands far fewer nodes but may return a suboptimal route. |
| h: None | `h = 0`, which turns A\* into Dijkstra and expands the most nodes. |
| h\* | One Dijkstra run from the goal over reversed edges gives the true lowest cost from every cell. The game compares h against it to flag overestimates. |

Implementation details (in [`source/src/game.js`](source/src/game.js)):

- The open list is a preallocated binary heap with lazy deletion. Closed nodes are never reopened, so the suboptimal routes in Bold mode are visible.
- Ties on f go to the node with the smaller h, the one closer to the goal.
- Which cells are open comes from the scene's density field. A cell is open water if its central 2.25 m core is all water. Two neighbouring cells connect only if the face between them is open too.

## The cockpit

- **Green screen ("A\* route computer")**: the route's cost, split into fuel and the number of sonar cells entered; h and the true h\* at the current cell, shown in red with "高估了" (overestimated) when h > h\*; and the number of nodes expanded. The cell under the crosshair shows its terrain, current, sonar coverage, and its g, h, f and h\*.
- **Compass**: the needle points to the next step (forward, left, right or behind), and the outer ring turns with the heading. The depth gauge and its lamps signal when to go up or down.
- **Fuel gauge** and three **sonar warning lamps**.
- **Sonar radar** (top-down, heading up): rock, kelp, sonar range, current arrows, the route, and the direction of the goal on the current layer.
- **Top row of switches and dials**: sonar weight w, h mode, show search (cells A\* expanded glow cyan in the water and open-list cells glow amber), radar on/off, take the advised step, restart, and generate a new sea.
- A sonar sweep is a red shell spreading from each station. When you are detected, the porthole flashes red and beeps. Drifting particles show the current, and the hull shakes when you face into it.

## Controls

| Key | Action |
|---|---|
| `←` `→` / `A` `D` | Turn 90° |
| `↑` / `W` | Forward one cell |
| `E` / `Q` | Up / down one cell |
| `Space` | Take the advised step |
| `1` `2` `3` | h mode: Safe / Bold / None |
| `[` `]` | Lower / raise the sonar weight w |
| `G` / `T` | Show search / radar |
| `R` / `N` | Restart / new sea |
| Drag the porthole, mouse wheel, `C` | Look around, set the crosshair distance, re-centre the view |
| `M` / `P` / `Esc` | Mute / performance stats / menu |

## Comparisons to demonstrate

These results were checked on sea #1 with w = 3:

| Setting | Route cost | Nodes expanded | Notes |
|---|---|---|---|
| Safe h | 34 (= h\*) | ~3,300 | Optimal; the autopilot delivers in 35 steps for cost 34 |
| Bold h | 36 | 36 | 2 above optimal; h is flagged as overestimated |
| No h (Dijkstra) | 34 | ~5,300 | Optimal, with the most work |

Setting **w = 0** makes the route cut through 7 sonar cells, and following it fails after 3 detections. Raising w makes A\* route around the sonar.

## Building from source

The source is in [`source/src`](source/src). Building needs Node.js 18 or newer:

```bash
cd source
npm install
npm run build            # writes ../index.html (minified)
npm run build:readable   # unminified, easier to debug
```

| File | Contents |
|---|---|
| `game.js` | Navigation grid, A\*, reverse Dijkstra (h\*), sea generation (currents, sonar, start and goal), movement and rules, sound effects |
| `cockpit.js` | Cockpit drawn with Canvas 2D: porthole, gauges, green screen, radar, top controls and mouse input |
| `shaders.js` | Scene shaders, plus the headlight lighting (`spot`) and the sprite shader for game markers (`W_GAME`) |
| `main.js` | Renderer, with the navigation grid, marker pass, submarine camera and keyboard controls wired in |
| `world.js`, `math.js`, `audio.js`, `quality.js` | The original scene's world generation, math helpers, ambient sound and detail levels |

## Credits

The underwater scene comes from [Abyssal Garden](https://github.com/Noniv/abyssal-garden) (MIT License, © 2026 Maksymilian Dendura; see [LICENSE](LICENSE)). This project adds the gameplay, A\* planning, headlight lighting and cockpit interface on top of it.
