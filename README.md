# Abyss Route: Submarine Navigation with A*

**CS 5800 Final Project · AI Innovation component · Group 1**

**Team:** Zihao Li, Tavish Hookoom, Debbie Viona, Chengchi Jiang, Yongxuan Li, Ying Lu

Pilot a submarine through a dark, procedurally generated seabed and deliver cargo to a drop-off point. An **A\* route computer** plans the path in real time, and every part of the algorithm is visible and adjustable from the cockpit: the cost function, the heuristic h, the nodes A\* expands, and the true lowest cost h\*.

The game turns the main lesson of A\* into something you can see: **the heuristic decides how much work the search does, and whether the route it finds is the best one.**

![Cockpit view with the golden A* route outside the porthole](screenshots/cockpit.png)

---

## What the game demonstrates

| A\* idea | Where you see it in the game |
|---|---|
| f(n) = g(n) + h(n) | The crosshair readout shows g, h, f and h\* for any cell |
| Expanded nodes vs. the open list | **Show search** lights expanded cells cyan and open-list cells amber |
| Admissible heuristic → optimal route | **Safe** mode: route cost always equals h\* |
| Overestimating heuristic → suboptimal route | **Bold** mode: fewer nodes, but a more expensive route, flagged on screen |
| h = 0 is Dijkstra | **None** mode: same optimal route, the most nodes expanded |
| The cost function shapes the route | The **sonar weight** dial trades fuel against detection risk |

---

## Results: Safe vs. Bold vs. None

Measured on sea #1 with sonar weight w = 3:

| Heuristic | h | Route cost | Nodes expanded | Outcome |
|---|---|---|---|---|
| **Safe** | 0.5 × Manhattan | **34** (= h\*) | ~3,300 | Optimal; the autopilot delivers in 35 steps |
| **Bold** | 2 × Manhattan | 36 | **36** | 2 above optimal; flagged as an overestimate |
| **None** (Dijkstra) | 0 | **34** | ~5,300 | Optimal, with the most work |

**What this shows**

- **Safe and None find the same optimal route,** but Safe expands about 40% fewer nodes. A\* never does more work than Dijkstra.
- **Bold is fast but wrong.** By overestimating, it expands only 36 nodes but returns a route 2 units more expensive. An overestimate buys speed at the cost of the guarantee.
- **Safe is a cautious estimate.** 0.5 × Manhattan is well below the true cost in most of the sea, which is why it still expands thousands of nodes. A tighter admissible heuristic would prune more.

**The cost function matters too.** With w = 0, sonar costs nothing, so the route cuts straight through 7 sonar cells and following it fails after 3 detections. Raising w makes A\* steer around the sonar.

---

## Why we built it

We love games and were drawn to the idea of exploring the deep sea. A submarine gave us a natural setting to show something most A\* explanations only state: how the search predicts its way toward a goal, on the go, using an estimate of the distance left.

**What went wrong, and how we fixed it.** Our first version was a working game, but A\* stayed hidden. The AI-generated code used A\* to move the submarine, yet nothing on screen showed the search itself, so the game couldn't teach the algorithm. We redesigned the interface around the search: the cyan expanded cells, the amber open list, the h vs. h\* readout and the switchable heuristic modes. We then refined the AI prompts until each part of A\* was visible and adjustable from the cockpit.

**Takeaway.** The heuristic controls the trade-off: a cautious, admissible estimate guarantees the best route, while a bold one finds a route faster but can miss the best one.

---

## How we verified it

- **True cost h\*:** one Dijkstra run from the goal over reversed edges gives the exact lowest cost from every cell. The game compares h against h\* at every cell and flags any overestimate in red.
- **Optimality check:** in Safe and None modes, the route cost equals h\* at the start cell (34 on sea #1).
- **Admissibility of Safe:** every move costs at least 0.5 fuel and changes the Manhattan distance by at most 1, so 0.5 × Manhattan can never exceed the true cost, and it never drops by more than a step costs. It is both admissible and consistent.
- **Visible failure in Bold:** closed nodes are never reopened, so Bold's suboptimal routes show up instead of being silently repaired.

---

## Running it

Open [`index.html`](index.html) in **Chrome or Edge**. The game needs **WebGPU**. There is nothing to install, and it works offline.

---

## How to play

- The world is a grid of 3 m cubic cells (40 × 14 × 36). The submarine occupies one cell and faces north, east, south or west.
- `←` `→` turn 90° and **cost no fuel**. `↑` moves forward one cell; `E` / `Q` move up / down one cell.
- **Fuel per move:** 1 normally, **0.5 with the current, 2 against it**, plus 1 when entering a kelp forest.
- **Sonar:** each time you enter a cell covered by sonar, you are detected once. The mission fails after 3 detections or when you run out of fuel.
- **Golden beacons** outside the porthole mark the route A\* found. They dim further ahead and grow larger at turns. Press `Space` to take the advised next step.

---

## The search problem

| | |
|---|---|
| **State** | The submarine's cell. Heading is left out because turning is free. |
| **Neighbours** | 6-connected: east, west, north, south, up, down. Rock and shipwreck cells are blocked. |
| **Step cost** | `fuel(a → b) + w × [b is covered by sonar]`, with sonar weight w set from 0 to 8 by a dial |
| **h: Safe** | `0.5 × Manhattan distance`. Never overestimates, so A\* returns an optimal route. |
| **h: Bold** | `2 × Manhattan distance`. Can overestimate, so A\* expands far fewer nodes but may return a suboptimal route. |
| **h: None** | `h = 0`, which turns A\* into Dijkstra and expands the most nodes. |
| **h\*** | Exact lowest cost to the goal from every cell, from a reverse Dijkstra run. Used to flag overestimates. |

**Implementation details** (in [`source/src/game.js`](source/src/game.js)):

- The open list is a preallocated binary heap with lazy deletion. Closed nodes are never reopened.
- Ties on f go to the node with the smaller h, the one closer to the goal.
- Open cells come from the scene's density field. A cell is open water if its central 2.25 m core is all water, and two neighbouring cells connect only if the face between them is open too.

**Complexity.** The grid has V = 40 × 14 × 36 = 20,160 cells, and each has at most 6 neighbours, so E ≤ 6V. With a binary heap, A\*'s worst case matches Dijkstra's: O((V + E) log V) time and O(V) memory. With a consistent heuristic, A\* never expands more nodes than Dijkstra, and a more accurate heuristic expands fewer: on sea #1, Safe expands about 3,300 cells against Dijkstra's 5,300, out of 20,160. Memory is the main limit, since A\* stores every node it generates.

---

## The cockpit

- **Green screen ("A\* route computer"):** route cost, split into fuel and sonar cells entered; h and the true h\* at the current cell, shown in red when h > h\*; and the number of nodes expanded. The cell under the crosshair shows its terrain, current, sonar coverage, and its g, h, f and h\*.
- **Compass:** the needle points to the next step (forward, left, right or behind), and the outer ring turns with the heading. The depth gauge and its lamps signal when to go up or down.
- **Fuel gauge** and three **sonar warning lamps**.
- **Sonar radar** (top-down, heading up): rock, kelp, sonar range, current arrows, the route, and the direction of the goal on the current layer.
- **Top switches and dials:** sonar weight w, h mode, show search, radar on/off, take the advised step, restart, and generate a new sea.
- **Atmosphere:** sonar sweeps spread as red shells from each station. When you are detected, the porthole flashes red and beeps. Drifting particles show the current, and the hull shakes when you face into it.

---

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

---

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

---

## References and credits

- The underwater scene comes from [Abyssal Garden](https://github.com/Noniv/abyssal-garden) (MIT License, © 2026 Maksymilian Dendura; see [LICENSE](LICENSE)). This project adds the gameplay, A\* planning, headlight lighting and cockpit interface on top of it.
- S. Russell and P. Norvig, *Artificial Intelligence: A Modern Approach*, 3rd ed., Section 3.5.2.
- A. Patel, "Introduction to the A\* Algorithm," Red Blob Games.
- AI tools used: Claude, ChatGPT, Claude Code, Codex.