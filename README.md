# Material Synergy Engine

A reusable 2D material engine with a Particle Lab test harness built with Phaser, TypeScript, and Vite. Paint 20 materials and explore qualitative reactions: lava ignites wood and oil, lava can solidify as water absorbs enough energy to boil, heat melts ice and turns sand into glass, salt dissolves into water, and acid erodes exposed solids.

## Engine configuration

Games import `Simulation` and config types from `src/engine/index.ts`. The core has no Phaser, DOM, demo scenes, default material IDs, or built-in material names. Particle Lab definitions and reaction data live in `src/demo/materials.ts`; presets live in `src/demo/scenes.ts`. `src/simulation.ts` is the lab's compatibility adapter.

Each world supplies material definitions and an ordered reaction list. String keys resolve to runtime IDs when the world is constructed. Slot zero is the sole empty-space sentinel; other IDs are assigned by config order. Use `sim.materialId(key)` rather than fixed numeric IDs. The registry supports up to 256 definitions including empty space.

```ts
import { Simulation, type WorldConfig } from './src/engine';

const config: WorldConfig = {
  materials: [
    { key: 'void', name: 'Void', state: 'Empty', density: 0,
      thermal: { initialTemperature: 0, capacity: 1, conductivity: 0, airTransfer: 0 } },
    { key: 'resin', name: 'Resin', state: 'Solid', density: 900,
      thermal: { initialTemperature: 0, capacity: 2, conductivity: .02, airTransfer: .16 } },
    { key: 'solvent', name: 'Solvent', state: 'Liquid', density: 1100,
      thermal: { initialTemperature: 0, capacity: 1, conductivity: .12, airTransfer: .16 } },
  ],
  reactions: [{
    inputs: { self: ['solvent'], neighbor: ['resin'] },
    conditions: { minTemperature: 0 },
    outputs: [{ target: 'neighbor', material: 'void' }, { target: 'self', material: 'void' }],
    counter: 'dissolved', stop: true,
  }],
};
const sim = new Simulation(config, 240, 144, 42);
sim.set(10, 143, sim.materialId('resin'));
sim.set(11, 143, sim.materialId('solvent'));
sim.step();
```

Thermal config declares initial temperature, heat capacity, conductivity, exposed-air transfer and optional liquid expansion. Use `WorldConfig.phases` for energy-driven changes. The original one-way `thermal.phaseChange` and fixed `source` settings remain available for older worlds. Optional `combustion` data declares sustained ignition exposure, finite fuel, burn rate, heat release, gas emissions, residue, mass loss and extinguishing materials. Burning fuel retains its material identity. The older `flammability` and `heatIgnition` replacement behaviors remain available to other engine consumers, but cannot be combined with progressive combustion on one material. Particle Lab uses progressive combustion exclusively. See [combustion design and verification](docs/combustion.md).

Failure config declares impact speed thresholds and stress compression/bending strengths, evaluation interval, section sampling radius, minimum body size, fracture budget, output and counter. Lifetimes, emissions, motion cadence and vapor drift are also data. Omitted behaviors are inactive. No callbacks or executable config are required.

Reactions examine neighbors left, right, above, below. Rules run in declaration order for each matching pair. Conditions check the actor's temperature and optional seeded probability; outputs apply in order. `empty-neighbor` selects the first currently empty neighbor of the actor, skipping that output when none exists. `stop` ends the actor's reaction processing for that tick. Solid actors can react too. Invalid references and numeric limits fail during construction.

The constructor copies and freezes definitions/rules so editing source config cannot alter a running simulation. A seed plus identical config, ordered inputs and tick count produces identical output. Rendering consumes no simulation randomness. Compatibility fixtures captured before this migration compare exact particles, lifetimes, temperatures, UVs, counters and RNG state with the new heat-ignition option disabled. Config tests define new materials and reorder the lab registry to prove behavior does not depend on built-in IDs. Replay serialization and event subscriptions remain future work; counters are the current observation API.

The workspace uses a 960×576 particle grid, with one particle per native canvas pixel. The mouse wheel zooms at the cursor; on touch screens, use the +/− controls and select Pan to drag the zoomed view before switching back to Paint or Erase. Fullscreen expands the whole lab, keeping material selection, brush controls, and playback controls available. Escape exits the expanded view; browsers that allow native fullscreen also hide browser chrome.

At 1× speed the simulation targets 60 fixed updates per second, independently of the rendering FPS counter. Slow frames have a bounded catch-up budget to avoid freezing the interface. Steam uses translucent, soft vapor rendering with irregular buoyant drift. Particle lifetimes are scaled for the 60 Hz simulation.

## Material rendering

The separate renderer in `src/rendering.ts` adds seamless procedural wood grain, mineral facets, ice veins, granular powders, and molten lava textures. Edge highlights and contact shadows suggest depth. Liquid surfaces reflect light and darken with depth; water, ice, and glass blend with the background for a translucent appearance. Lava and fire generate a soft warm light field. Steam and smoke use soft density layers.

Texture coordinates travel with particles, so grain follows falling and broken pieces. Textures and the background are cached; hot-material lighting is diffused at one-eighth resolution, and unlit empty areas skip shading work. These are artistic 2D approximations, not ray-traced shadows, 3D geometry, or physically accurate refraction.

## Connected solids

Wood, ice, stone, glass, concrete, and grass cells of the same material bond along shared edges. Unsupported pieces fall together. Solids displace liquids and gases without deleting them. Painting, erosion, burning, and melting update the connected pieces; disconnected fragments fall independently. Touching pieces of the same material join together. Concrete is dense and nonflammable; grass is a light combustible solid with no automatic growth. Acid erodes both.

Acid is a simplified game material: one acid cell consumes one exposed wood or stone cell, or melts one ice cell, then is spent. Glass resists this acid. Try **Break a beam** to see acid cut off the unsupported end of a wooden beam. Pause while building, then play to apply gravity. There are no fixed building materials.

Solid motion has vertical acceleration, collisions, density-based buoyancy, and rotation. Overhanging pieces tip when their centre of mass lies outside the supporting footprint. Uneven buoyancy rotates floating pieces; slender upright floating shapes receive one tiny perturbation to escape perfect grid symmetry. Try **Tip a beam**.

Rigid poses retain floating-point cell coordinates while rotating. Rasterization assigns unique nearby voxels to preserve particle count, temperature, and texture coordinates. Outlines change slightly from voxel rounding. This is an approximate torque/collision solver, without full horizontal dynamics, friction, or a general contact-impulse solver.

Try **Heat a support**. Two wooden posts carry identical stone slabs. Lava heats the right post. Point at a post to read the local strength as a percentage of its original capacity. The loaded hot section can break into loose splinters before ignition. Splinters retain temperature, remaining fuel fraction and active burning. The left post provides a cold control.

A solid can opt into `failure.stress.weakening`. Wood uses `{ startTemperature: 120, endTemperature: 540, hotStrength: 0.08, depletedStrength: 0.15 }` in model degrees. Compression and bending capacity decrease linearly from full strength to 8% over that temperature range, clamped at both ends. A separate multiplier drops linearly from 100% to 15% as fuel runs out. Cooling reverses only the temperature effect. Omit `depletedStrength` for heat alone. Both strength fractions must be positive and at most one.

`sim.strengthAt(x, y)` returns the combined fraction, 1 for constant-strength stress materials, or null for cells without a stress model. This measures capacity, not load or probability of failure. Wood checks stress every 24 ticks for pieces of at least eight cells. The model spreads total load evenly before routing it through the structure. Results depend on cell scale and are intended for gameplay.

Concrete has authored compression and bending strengths. A support-path model distributes weight toward supporting cells; narrow sections accumulate stress, while thicker sections resist bending. Overloaded cells become equal-density rubble, allowing disconnected chunks to fall. Try **Concrete stress**. The model is not an elastic structural solver or an engineering safety tool; carried loads are approximated and strength depends on voxel scale.

Glass shatters into equal-density loose shards when its downward relative impact speed reaches 1.1 cells/tick against stone, concrete, glass, or the floor. Glass-on-glass impacts are detected before touching pieces can bond; both pieces can shatter. Gentle landings and water-slowed sinking leave glass intact. Wood is treated as a cushioned surface. Try **Shatter glass**. Debris preserves cell count and model mass, without a full impact-energy or crack-propagation solver.

## Heat transfer

Try **Boil through glass**. A continuous glass membrane separates a shallow layer of water from a finite lava reservoir. Point at water as it reaches 212 °F. The inspector shows how much latent heat it has absorbed while the temperature holds steady. Steam rises and can condense against the cooler lid. The membrane is one cell thick at every resolution.

Define the transitions once for a material family. The same boundaries work with an empty reaction list.

```ts
const phases: WorldConfig['phases'] = [
  { cold: 'ice', hot: 'water', point: 0, latentHeat: 40, heatingCounter: 'melting', coolingCounter: 'freezing' },
  { cold: 'water', hot: 'steam', point: 100, latentHeat: 600, heatingCounter: 'boiling', coolingCounter: 'condensation' },
];
```

Use model degrees for `point`. The lab displays Fahrenheit, so enter 0 for 32 °F and 100 for 212 °F. Heating can go from solid or powder to liquid to gas, or between materials in the same group. Fixed sources, combustion fuels and legacy melt definitions cannot participate in these boundaries.

Each material key refers to a configured particle type. Heat capacity is energy per cell per model degree. A water cell starting at 0 needs 400 units to reach 100 and another 600 to vaporize. Removing heat reverses partial progress first. Once a transition completes, surplus energy changes the new phase's temperature using its own capacity. The reverse transition releases the same latent energy. `sim.addHeat(x, y, energy)` applies a signed energy input to a finite cell. `latentEnergyAt` returns signed progress in energy units and `phaseProgressAt` returns the target and fraction or null. Clearing and repainting reset progress. Swaps and rigid motion carry it with the particle.

Stone and lava share a reversible boundary at 800. Sand fuses irreversibly into glass at 900. Brine separates at 105 when it has absorbed its latent heat and an adjacent space is available for salt. A blocked cell retains the energy until space opens. The inspector reports the wait and `phaseProgressAt` includes `blocked: true`. Finite impact debris, stress fragments and burnout residue receive the old temperature times capacity plus pending signed latent heat. A product with half the capacity therefore starts twice as hot in model degrees. For other replacements, including reaction products, this rule applies only when the donor has a phase boundary or legacy melt setting. Deleted cells carry no heat into other products. The product resolves its own boundaries. This local rule does not model chemical energy or reconstruct past transitions. All thresholds are authored game values at a single assumed pressure.


Lava and fire heat a separate coarse field that spreads and fades through nearby space. Particles carry temperature as they move. Adjacent matter conducts heat; exposed surfaces exchange heat with the surrounding field. Wood conducts more slowly than mineral materials, and water has a higher heat capacity. Ice starts at -10 model degrees, warms toward 0, then absorbs a finite melting-heat budget before changing into water. Dry-grass-like lab material requires 24 consecutive ticks above approximately 550 °F; wood requires 90 ticks above approximately 650 °F. Oil requires 18 ticks above 482 °F. Direct contact heats fuel without replacing it. Wood chars and loses mass while remaining a connected solid; exhausted sections become ash and release unsupported branches. Water and saltwater quench neighboring fuel, retaining its remaining fuel and char.

Try **Burn a tree** for a repeatable localized ignition at a contained ember bed below the fir. **Fir tree** remains the unlit control.

Try **Heat across a gap**: glass walls keep lava away from the ice. The nearby block melts from its exposed edges while the distant block stays cold. Try **Ignite across a gap** to compare grass and wood heated without contact. Point the brush at air or matter to inspect temperature. Clear resets particles, temperature, and residual heat.

Particle motion runs at 60 Hz and conduction at 20 Hz. For contacts involving a phase participant or finite radiator, adjacent cells exchange equal and opposite heat using the lower conductivity, limited to a quarter of either cell's capacity per face for numerical stability. A liquid with positive `thermal.expansion` has lower flow density when warm, so cooler particles can sink and move warmer ones upward. This approximation keeps cell volume and nominal mass fixed. Other pairs retain legacy rates. Set `WorldConfig.dynamicHeat: true` as in Particle Lab to apply the limits and continue conduction throughout the world. Legacy one-way melts can also be triggered directly by `addHeat`.

Ambient is 0 model degrees (32 °F). Finite `radiates` cells cool while exposed. The 8-cell air field approximates heating across gaps and can leak around barriers. Every thermal update caps total positive air heating from finite radiators at the energy they shed into open space. Receivers share that world-wide budget in proportion to demand. Distant emitters can therefore affect each other's allocation. Unused heat dissipates. Fixed sources and burning fuel supply a separate air field. Ambient exchange, combustion, chemical reactions, particle removal and open boundaries can still add or remove energy. Flame gas still expires and water still quenches burning fuel. Steam has no lifetime timer. Gas can leave at the top edge. There is no pressure solver or calibrated thermochemistry.

## Density and mass

Every material has a representative model density. Each equal-volume cell has mass `density / 1000` in model units: one water cell equals 1 u. Connected solid mass is the sum of its cells, and changes when cells are added, erased, burned, melted, or eroded. The inspector shows density, mass per cell, and the mass of the solid under the brush. Try **Sink or float** to compare wood, ice, and glass in water.

Heavier liquids settle beneath lighter liquids. Wood and ice float partially submerged; stone and glass sink. All solid masses share the same free-fall acceleration. Displaced-liquid mass provides buoyancy, fluid drag slows motion, and supported cargo contributes to a piece's load. Small loads can rise with a wooden raft; sufficiently heavy loads sink it. Body weight and downward momentum determine whether a piece can nudge loose powder sideways. Collision and movement preserve particle counts; cleared scenes reset momentum.

Density values are nominal game parameters with optional thermal expansion for flow and buoyancy. Buoyancy estimates immersion from fluid alongside solid row segments; load sharing and powder resistance are approximations. There is no physical length scale, kilogram mass, full pressure solver, or general rigid-body dynamics. Combustion reduces connected-body mass progressively toward the configured remaining-mass fraction. Exhaustion replaces the cell with its configured residue. Other chemical reactions and phase changes still replace fixed-volume cells. Emission/residue counts do not conserve physical mass.

## Run

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Drag to paint; right-click or choose Erase to remove particles. Scroll the mouse wheel over the workspace to zoom toward the pointer, from 100% to 800%. The percentage above the canvas resets the view to 100%. Zoom changes the view and brush targeting, not the simulation resolution. Space pauses, brackets change brush size, and F toggles fullscreen. Focus the workspace and use arrow keys to position the brush and Enter to paint. Painting also works with touch.

Use the example scenes or start with Blank canvas. Pause to build structures, then press Play. Step advances one simulation tick while paused. Clear removes all particles and reaction counters.

## Verify

```sh
npm run verify
```

Runs deterministic simulation tests, TypeScript checking, and the production build. The standalone library is in `src/engine/`; Phaser rendering, input, and HTML controls are in `src/main.ts` and `src/rendering.ts`.

## Scope

This is a game with simplified material rules, not a scientific chemistry simulator. Reactions combine adjacency, thermal phase transitions, and finite flame and smoke lifetimes, without oxygen, pressure, or energy conservation. Short-lived flame gas rises away from burning fuel; procedural flame tongues stay rooted at active surfaces. Flames expire into empty space, while ash comes only from consumed fuel. No accounts, servers, paid APIs, or external persistence are used. Scenes are not saved across reloads. Fonts use Google Fonts with local fallbacks.


### Reproducing the boiler inspection

After `npm run build`, run `python scripts/check-boiler.py` with Python Playwright and Google Chrome installed. The script serves the build on loopback, pauses the lab, completes exactly 30 landscape ticks, loads **Boil through glass**, and steps to tick 612. Screenshots go to `output/`. Scene loading preserves the random sequence, so starting a fresh engine directly in the boiler produces different counts. Compare runs with the same starting history.
