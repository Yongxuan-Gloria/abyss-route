# Abyss Route: Submarine Navigation with A*

**CS 5800 Final Project · AI Innovation component · Group 1**

**Team:** Zihao Li, Tavish Hookoom, Debbie Viona, Chengchi Jiang, Yongxuan Li, Ying Lu

Pilot a submarine through a dark, procedurally generated seabed and deliver cargo to a drop-off point. An **A\* route computer** plans the path in real time, and every part of the algorithm is visible and adjustable from the cockpit: the cost function, the heuristic h, the nodes A\* expands, and the true lowest cost h\*.

The game turns the main lesson of A\* into something you can see: **the heuristic decides how much work the search does, and whether the route it finds is the best one.**

![Cockpit view with the golden A* route outside the porthole](screenshots/cockpit.png)

<!-- Screenshots to add: screenshots/replay.png (F replay), screenshots/compare.png (B comparison), screenshots/creatures.png (turtle, clownfish, seahorse, octopus), screenshots/effects.png (Shift 1-7 on vs. off) -->

---

## What the game demonstrates

| A\* idea | Where you see it in the game |
|---|---|
| f(n) = g(n) + h(n) | The crosshair readout shows g, h, f and h\* for any cell |
| Expanded nodes vs. the open list | **Show search** lights expanded cells cyan and open-list cells amber |
| Admissible heuristic → optimal route | **Safe** mode: route cost always equals h\* |
| Overestimating heuristic → suboptimal route | **Bold** mode: fewer nodes, but a more expensive route, flagged on screen |
| h = 0 is Dijkstra | **None** mode: same optimal route, the most nodes expanded |
| A better admissible h prunes more | **Tight** mode: same optimal route as Safe, about 23% fewer nodes |
| How A\* grows its frontier | **Replay** (`F`) steps through the search one expansion at a time |
| The cost function shapes the route | The **sonar weight** dial trades fuel against detection risk |

---

## Results: Safe vs. Tight vs. Bold vs. None

Measured on sea #1 with sonar weight w = 3:

| Heuristic | h | Route cost | Nodes expanded | Outcome |
|---|---|---|---|---|
| **Safe** | 0.5 × Manhattan | **36.5** (= h\*) | 3,479 | Optimal; 37 moves |
| **Tight** | per-axis Manhattan × cheapest step | **36.5** | 2,676 | Optimal, with 23% fewer nodes than Safe |
| **Bold** | 2 × Manhattan | 42 | **159** | 5.5 above optimal; flagged as an overestimate |
| **None** (Dijkstra) | 0 | **36.5** | 5,168 | Optimal, with the most work |

Press `B` in the game to see this table for the current sea and w, with all four routes drawn on the maps.

**What this shows**

- **Safe, Tight and None find the same optimal route,** but Safe expands about 33% fewer nodes than None, and Tight about 48% fewer. A\* with a consistent heuristic never does more work than Dijkstra.
- **Bold is fast but wrong.** By overestimating, it expands only 159 nodes but returns a route 5.5 units more expensive. An overestimate buys speed at the cost of the guarantee.
- **Safe is a cautious estimate.** 0.5 × Manhattan is well below the true cost in most of the sea, which is why it still expands thousands of nodes. **Tight** shows what a better admissible estimate buys: each axis is priced at the cheapest move this sea allows in that direction (0.5 only where a current helps), so h is closer to h\* and A\* prunes more.

**The cost function matters too.** With w = 0, sonar costs nothing. Searched over cells alone, the cheapest route (34 fuel) cuts straight through 14 sonar cells, and following it fails at the third detection: the planner priced detections but did not know they end the mission. A\* now searches over (cell, detections so far), and a move that would be the third detection is not in the graph, so even at w = 0 it returns a route that can be flown: 36.5 fuel on sea #1. From w = 1 up, w only decides how much fuel a detection is worth avoiding; whether the route survives no longer depends on it. Following the advice at w = 0 delivered the cargo on all 60 runs we tried (seas 2 to 21, with Safe, Bold and Tight).

---

## Why we built it

We love games and were drawn to the idea of exploring the deep sea. A submarine gave us a natural setting to show something most A\* explanations only state: how the search predicts its way toward a goal, on the go, using an estimate of the distance left.

**What went wrong, and how we fixed it.** Our first version was a working game, but A\* stayed hidden. The AI-generated code used A\* to move the submarine, yet nothing on screen showed the search itself, so the game couldn't teach the algorithm. We redesigned the interface around the search: the cyan expanded cells, the amber open list, the h vs. h\* readout and the switchable heuristic modes. We then refined the AI prompts until each part of A\* was visible and adjustable from the cockpit.

**Takeaway.** The heuristic controls the trade-off: a cautious, admissible estimate guarantees the best route, while a bold one finds a route faster but can miss the best one.

---

## How we verified it

- **True cost h\*:** one Dijkstra run from the goal over reversed edges gives the exact lowest cost from every cell. The game compares h against h\* at every cell and flags any overestimate in red.
- **Optimality check:** in Safe, Tight and None modes, the route cost equals h\* at the start cell (36.5 on sea #1).
- **Admissibility of Safe:** every move costs at least 0.5 fuel and changes the Manhattan distance by at most 1, so 0.5 × Manhattan can never exceed the true cost, and it never drops by more than a step costs. It is both admissible and consistent.
- **Admissibility of Tight:** a move along one axis changes only that axis's distance, by 1, and costs at least the cheapest move in that direction, so the sum over the axes can never exceed the true cost. It is also consistent. After every new sea or change of w, the game checks h ≤ h\* at every cell for Safe and Tight; a failure raises an alarm in the cockpit.
- **Detections as a constraint:** a headless test compares A\* with a plain Dijkstra over (cell, detections) on 150 random small seas, with w = 0, 1, 3 and 0 to 2 detections already taken. Safe, Tight and None match it every time, Bold is never cheaper, and no route reaches a third detection. The constraint changed the best cost in 28 of them.
- **Decoration stays out of the search:** the fish, jellyfish, manta rays, turtles, clownfish, seahorses, octopuses and the companion fish are not in the navigation grid. They only read the grid to keep clear of rock, so routes, costs and node counts do not depend on them.
- **Visible failure in Bold:** closed nodes are never reopened, so Bold's suboptimal routes show up instead of being silently repaired.

---

## Running it

Open [`index.html`](index.html) in **Chrome or Edge**. The game needs **WebGPU**. There is nothing to install, and it works offline. From a terminal, run `open -a "Google Chrome" index.html` in this folder (macOS).

- The menu offers **Dive** (play), **Demo** (the A\* autopilot flies the route sea after sea; *h-mode tour* makes it cycle through Safe, Bold, None and Tight with captions) and a **quality** choice: Low, Medium or High.
- Loading takes a few seconds while the seabed is generated and the shaders compile.
- Without WebGPU the page explains how to turn it on instead of showing a blank screen.
- If the frame rate stays low even at the lowest dynamic resolution, the game reloads one quality level lower and says so.

---

## How to play

- The world is a grid of 3 m cubic cells (40 × 14 × 36). The submarine occupies one cell and faces north, east, south or west.
- `←` `→` turn 90° and **cost no fuel**. `↑` moves forward one cell; `E` / `Q` move up / down one cell.
- **Fuel per move:** 1 normally, **0.5 with the current, 2 against it**, plus 1 when entering a kelp forest.
- **Sonar:** each time you enter a cell covered by sonar, you are detected once. The mission fails after 3 detections, or when the fuel left is less than the least fuel any way to the drop-off needs (the game tells you as soon as that happens, instead of waiting for the tank to run dry).
- **Golden beacons** outside the porthole mark the route A\* found. They dim further ahead and grow larger at turns. Press `Space` to take the advised next step. The route never includes a third detection. If it would need more fuel than is left while a cheaper way still gets there, A\* switches to the least-fuel route and says so.
- **The drop-off** is marked by two gold rings turning on the seabed and sparks spiralling up a column of light, visible from across the sea and faintly through rock. Delivering sets off a burst of light and a rating of up to three stars: delivered, never detected, and a route within 5% of the cheapest one from the start (priced with the w you started with).

---

## The search problem

| | |
|---|---|
| **State** | The submarine's cell and how many times it has been detected so far (0, 1 or 2). Heading is left out because turning is free. A move that would be the third detection is not an edge. |
| **Neighbours** | 6-connected: east, west, north, south, up, down. Rock and shipwreck cells are blocked. |
| **Step cost** | `fuel(a → b) + w × [b is covered by sonar]`, with sonar weight w set from 0 to 8 by a dial |
| **h: Safe** | `0.5 × Manhattan distance`. Never overestimates, so A\* returns an optimal route. |
| **h: Bold** | `2 × Manhattan distance`. Can overestimate, so A\* expands far fewer nodes but may return a suboptimal route. |
| **h: Tight** | `Σ |Δaxis| × cheapest step on that axis`. Admissible and consistent, and closer to h\* than Safe. |
| **h: None** | `h = 0`, which turns A\* into Dijkstra and expands the most nodes. |
| **h\*** | Exact lowest cost to the goal from every cell, from a reverse Dijkstra run. Used to flag overestimates. |

**Implementation details** (in [`source/src/game.js`](source/src/game.js)):

- The open list is a preallocated binary heap with lazy deletion. Closed nodes are never reopened.
- States are (cell, detections), 3 × 20,160 of them. A state is skipped when the same cell has already been reached with fewer detections for no more cost, since everything reachable from it is reachable from that one at the same cost. Without this rule Safe expanded 6,306 states on sea #1 instead of 3,479.
- Every h ignores the detection count, so it estimates a looser problem and stays admissible and consistent. h\* comes from a reverse Dijkstra over the states; the cockpit shows it at the current detection count.
- Ties on f go to the node with the smaller h, the one closer to the goal.
- Open cells come from the scene's density field. A cell is open water if its central 2.25 m core is all water, and two neighbouring cells connect only if the face between them is open too.

**Complexity.** The grid has 40 × 14 × 36 = 20,160 cells, and with 3 detection levels the search has V = 60,480 states, each with at most 6 neighbours, so E ≤ 6V. With a binary heap, A\*'s worst case matches Dijkstra's: O((V + E) log V) time and O(V) memory. With a consistent heuristic, A\* never expands more nodes than Dijkstra, and a more accurate heuristic expands fewer: on sea #1, Tight expands 2,676 states and Safe 3,479, against Dijkstra's 5,168, out of 60,480. Memory is the main limit, since A\* stores every node it generates.

---

## The cockpit

- **Green screen ("A\* route computer"):** route cost, split into fuel and sonar cells entered; h and the true h\* at the current cell, shown in red when h > h\*; and the number of nodes expanded. The cell under the crosshair shows its terrain, current, sonar coverage, and its g, h, f and h\*.
- **Compass:** the needle points to the next step (forward, left, right or behind), and the outer ring turns with the heading. The depth gauge and its lamps signal when to go up or down.
- **Fuel gauge** and three **sonar warning lamps**.
- **Minimap** (`T`, top-down, heading up): rock, kelp, sonar range, current arrows, the route, and the direction of the goal on the current layer.
- **Tactical map** (`M`): the whole operating area, north up, with the search, the route and, in comparison mode, all four h modes' routes. `Y` overlays the h / h\* heat map.
- **Sonar on the maps:** a station covers a ball, but the maps show one layer. Each station's reach is marked by a single dashed circle; the cells it actually covers on your layer are tinted red (over the search marks), so near the top or bottom of the ball the red patch is much smaller than the circle, and above or below it there is none. Right after you move up or down, ▼n / ▲n shows for a moment how many layers below or above you each station sits. Flying over a station is a legal way past it, and A\* often does it.
- **Top switches and dials:** sonar weight w, h mode, show search, map and minimap, take the advised step, restart, and generate a new sea.
- **Replay and comparison panels:** `F` replays the search one expansion at a time; `B` shows route cost, nodes expanded and time for every h mode from the current cell.
- **Atmosphere:** sonar sweeps spread as red shells from each station. When you are detected, the porthole flashes red and beeps. Drifting particles show the current, and the hull shakes when you face into it.

---

## The underwater world

Everything that moves is decoration: no creature is part of the navigation grid, and none changes a route, a cost or a rule. All of them keep clear of rock, the wreck and the whale fluke, and stay out of the way of the crosshair and the route beacons.

- **Jellyfish swarms** drift in mid-water, pulsing and glowing.
- **Fish schools and manta rays** follow loops fitted clear of the rock, and scatter when the submarine comes close.
- **Companion fish:** swims beside the porthole and circles it while you wait. Press `J` and it leads the way along the A\* route.
- **Sea turtles** cruise past and sometimes circle the submarine for a closer look.
- **Clownfish** live in anemones in the coral gardens. They hide when you approach and peek back out.
- **Seahorses** grip kelp stems with their tails and turn their heads to watch you.
- **Octopuses** sit on flat rock, arms writhing, and slowly change colour; they flush darker when you come near.

Each creature has four levels of detail (under 4 m, 4–10 m, 10–25 m, over 25 m) and is culled off screen.

---

## Controls

| Key | Action |
|---|---|
| `←` `→` / `A` `D` | Turn 90° |
| `↑` / `W` | Forward one cell |
| `E` / `Q` | Up / down one cell |
| `Space` | Take the advised step |
| `1` `2` `3` `4` | h mode: Safe / Bold / None / Tight |
| `[` `]` | Lower / raise the sonar weight w |
| `F` | Replay the search step by step |
| `K` / `,` `.` / `<` `>` / `L` | Replay: play or pause / one step back or forward / to the start or end / speed 1×, 4×, 16× |
| `B` | Compare the h modes (table and routes) |
| `Y` | h / h\* heat map on the maps |
| `Z` | Demo: A\* autopilot (any key gives control back) |
| `J` | Companion fish: lead along the route / swim beside |
| `Shift` + `1`–`7` | Simulated ray-traced effects on / off (see below) |
| `G` / `M` / `T` | Show search / tactical map / minimap |
| `R` / `N` | Restart / new sea |
| Drag the porthole, mouse wheel, `C` | Look around, set the crosshair distance, re-centre the view |
| `V` / `P` / `H` / `Esc` | Sound / performance stats / key list / menu |

### Lighting effects

Seven screen-space effects imitate ray tracing. Each one is toggled with `Shift` + its number; `P` shows the frame time and which effects are on. The detail level decides which start on: all seven on High; 1, 2, 3, 4 and 6 on Medium; 3 and 4 on Low.

| # | Effect | How it is approximated |
|---|---|---|
| 1 | Reflections | Screen-space ray march on the underside of the sea surface |
| 2 | Ambient occlusion | 10 samples of the depth buffer around each pixel |
| 3 | Soft shadows | Headlight shadows traced through the scene's distance field |
| 4 | Jellyfish refraction | The water behind each bell is bent and tinted |
| 5 | Light shafts | The headlight beam is blocked where rock lies between it and the eye |
| 6 | Bounce light | 4 screen-space samples of nearby lit surfaces, only inside the beam |
| 7 | Glowing creatures | Up to 16 jellyfish, anemones and the companion fish light the scene around them |

Measured on a laptop GPU at 1278 × 656 with full draw distance: 19.5 ms per frame with all effects off and 20.8 ms with all on. The most expensive effects are 6 (+0.45 ms) and 7 (+0.55 ms). Dynamic resolution holds 60 fps in normal play.

---

## Building from source

The source is in [`source/src`](source/src). Building needs Node.js 18 or newer:

```bash
cd source
npm install
npm run build            # writes ../index.html (minified)
npm run build:readable   # unminified, easier to debug
npm test                 # headless check of the search (test/astar.test.mjs)
```

| File | Contents |
|---|---|
| `game.js` | Navigation grid, A\*, reverse Dijkstra (h\*), sea generation (currents, sonar, start and goal), movement and rules, sound effects |
| `cockpit.js` | Cockpit drawn with Canvas 2D: porthole, gauges, green screen, radar, top controls and mouse input |
| `shaders.js` | Scene shaders, plus the headlight lighting (`spot`) and the sprite shader for game markers (`W_GAME`) |
| `main.js` | Renderer, with the navigation grid, marker pass, submarine camera and keyboard controls wired in |
| `teach.js` | Teaching tools: step-by-step replay of the search, the h-mode comparison, the h / h\* heat map |
| `demo.js` | Demo autopilot and the frame-rate guard, which drops the detail level if the frame rate stays low |
| `creatures.js` | Shared creature framework (levels of detail, culling, clearance from rock) and the fish, jellyfish and mantas |
| `friends.js` | The companion fish, turtles, clownfish and anemones, seahorses and octopuses |
| `rtfx.js` | Switches and per-frame data for the seven lighting effects (the effects themselves are in the post pass in `shaders.js`) |
| `world.js`, `math.js`, `audio.js`, `quality.js` | The original scene's world generation, math helpers, ambient sound and detail levels |

Every tuning value is a commented constant at the top of its file.

---

## References and credits

- The underwater scene comes from [Abyssal Garden](https://github.com/Noniv/abyssal-garden) (MIT License, © 2026 Maksymilian Dendura; see [LICENSE](LICENSE)). This project adds the gameplay, A\* planning and teaching tools, the cockpit interface, the headlight lighting and lighting effects, and the creatures on top of it. The floating boulders of the original scene were removed.
- S. Russell and P. Norvig, *Artificial Intelligence: A Modern Approach*, 3rd ed., Section 3.5.2.
- A. Patel, "Introduction to the A\* Algorithm," Red Blob Games.
- AI tools used: Claude, ChatGPT, Claude Code, Codex.