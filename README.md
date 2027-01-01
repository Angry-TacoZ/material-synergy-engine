# Material Synergy Engine

A reusable 2D material engine with a Particle Lab test harness built with Phaser, TypeScript, and Vite. Paint 20 materials and explore qualitative reactions: lava ignites wood and oil, water cools lava into stone and steam, heat melts ice and turns sand into glass, salt dissolves into water, and acid erodes exposed solids.

## World settings and measurements

Open **Gravity & units** in Particle Lab. Choose zero, Moon, Mars, Earth or twice Earth gravity, or enter a downward acceleration from 0 to 100 m/s² and select **Apply**. These presets change gravity alone. They leave the atmosphere unchanged. Pause and step to compare falls at fixed times. Clear resets matter, velocities and cumulative accounting while retaining the selected world settings. Reload to restore defaults.

US Customary starts with Fahrenheit. Metric and Scientific (SI) use Celsius and kelvin. Individual display choices are session-only and never change the physics. Coordinates count from the top left with positive x right, y down and z into the scene. The solver is still one 2D slice. Each occupied cell represents a volume of edge squared times thickness. Camera zoom does not set physical size.

```ts
import { Simulation } from './src/engine';
import { labConfig } from './src/demo/materials';

const sim = new Simulation({ ...labConfig, world: {
  cellSizeM: 0.05, thicknessM: 0.02, gravityMps2: 3.71,
  ambientK: 293.15, pressurePa: 101325,
}}, 64, 96);
sim.set(32, 5, sim.materialId('sand'));
sim.step();
sim.setGravity(0); // retains momentum
const center = sim.world.centerM(32, 5);
const snapshot = sim.accounting();
```

- Use `world: {}` for the new defaults. At 60 fixed ticks/s the edge is 9.81 / (60² × 0.06) meters (about 4.54 cm). Thickness defaults to one edge. This preserves the old solid acceleration at Earth gravity. Scale is configurable, with no claim of calibration across resolutions.
- Configurations omitting `world` retain historical motion for recorded replays. Calling `setGravity` opts them into physical motion. Prior cell swaps have no recorded velocity to restore. The new mode integrates vertical acceleration and checks each traversed cell for collisions. Gas buoyancy uses approximate dry air density from pressure / (287.05 × ambientK). Set pressure to zero for vacuum. Pressure is a background condition, not a fluid pressure solver. Custom movement delays still affect cell updates.
- Gravity also affects displacement forces, tipping and structural demand. Contact rules, lateral flow, drag, chemistry and strength thresholds remain approximations. Zero gravity removes weight. Existing velocity, reactions, contact and gas lifetimes may still change the scene. Only downward gravity is supported.
- `accounting()` scans current cell mass in kg, net mass edited in, and gas exported at the top since the last clear. The residual equals current minus net edits plus exports. Internal changes are deliberately visible, including fuel loss, expired gases, and the salt reaction. Floating point noise below one part per billion of current mass is suppressed only in the display.
- Potential energy uses cell centers above the floor. `gravityChangeJ` accumulates the change in potential energy from editing the field at fixed positions. Vertical momentum and kinetic energy exclude rotation, lateral motion and subcell position changes. Whole-world vertical totals are null for historical motion. Existing body APIs keep model masses and velocities for compatibility.
- `temperatureKAt` returns kelvin. Existing temperature and material fields retain Celsius-like values. Thermal inventory uses heat capacity times temperature relative to 0 °C plus stored melt heat. Thermal joules stay null unless the caller provides a calibrated `joulesPerHeatUnit`. The model excludes energy in the ambient field and chemical reservoirs.
- For a system with a defined boundary, `balance(before, after, netInput)` returns unexplained kg, momentum on three axes in kg·m/s, and joules. Supply signed external transfers including impulses and work. A zero residual only validates the terms included. The lab cannot certify total momentum or energy conservation.

Run `node --import tsx --test tests/physical.test.ts` for reference calculations, vacuum drops, live field changes, buoyancy, collisions and accounting. Run `npm run verify` for the full suite and production build.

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

Thermal config declares initial temperature, sustained source status, heat capacity, conductivity, exposed-air transfer, and optional phase-change point, heat budget, output and counter. Optional `combustion` data declares sustained ignition exposure, finite fuel, burn rate, heat release, gas emissions, residue, mass loss and extinguishing materials. Burning fuel retains its material identity. The older `flammability` and `heatIgnition` replacement behaviors remain available to other engine consumers, but cannot be combined with progressive combustion on one material. Particle Lab uses progressive combustion exclusively. See [combustion design and verification](docs/combustion.md).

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

Lava and fire heat a separate coarse field that spreads and fades through nearby space. Particles carry temperature as they move. Adjacent matter conducts heat; exposed surfaces exchange heat with the surrounding field. Wood conducts more slowly than mineral materials, and water has a higher heat capacity. Ice starts at -10 model degrees, warms toward 0, then absorbs a finite melting-heat budget before changing into water. Dry-grass-like lab material requires 24 consecutive ticks above approximately 550 °F; wood requires 90 ticks above approximately 650 °F. Oil requires 18 ticks above 482 °F. Direct contact heats fuel without replacing it. Wood chars and loses mass while remaining a connected solid; exhausted sections become ash and release unsupported branches. Water and saltwater quench neighboring fuel, retaining its remaining fuel and char.

Try **Burn a tree** for a repeatable localized ignition at a contained ember bed below the fir. **Fir tree** remains the unlit control.

Try **Heat across a gap**: glass walls keep lava away from the ice. The nearby block melts from its exposed edges while the distant block stays cold. Try **Ignite across a gap** to compare grass and wood heated without contact. Point the brush at air or matter to inspect temperature. Clear resets particles, temperature, and residual heat.

Thermal updates run at 20 Hz alongside 60 Hz particle motion, using an 8-pixel field with diffusion/cooling. Particle Lab defaults to Fahrenheit; the internal values remain on the original Celsius-like model scale, so reaction thresholds and replays are unchanged. Capacities and phase-change heat are authored game parameters. Ambient defaults to 0 model degrees (shown as 32 °F), lava/fire act as sustained heat sources, and material heating currently adds non-contact ice melting. Heat does not model physical radiation occlusion, convection, calibrated conduction, or energy conservation.

## Density and mass

Every material has a representative model density. Each equal-volume cell has mass `density / 1000` in model units: one water cell equals 1 u. Connected solid mass is the sum of its cells, and changes when cells are added, erased, burned, melted, or eroded. The inspector converts density, initial cell mass and solid mass to the selected display units. Try **Sink or float** to compare wood, ice, and glass in water.

Heavier liquids settle beneath lighter liquids. Wood and ice float partially submerged; stone and glass sink. All solid masses share the same free-fall acceleration. Displaced-liquid mass provides buoyancy, fluid drag slows motion, and supported cargo contributes to a piece's load. Small loads can rise with a wooden raft; sufficiently heavy loads sink it. Body weight and downward momentum determine whether a piece can nudge loose powder sideways. Collision and movement preserve particle counts; cleared scenes reset momentum.

Density values are nominal game parameters rather than temperature-dependent measurements. Buoyancy estimates immersion from fluid alongside solid row segments; load sharing and powder resistance are approximations. There is no physical length scale, kilogram mass, full pressure solver, or general rigid-body dynamics. Combustion reduces connected-body mass progressively toward the configured remaining-mass fraction. Exhaustion replaces the cell with its configured residue. Other chemical reactions and phase changes still replace fixed-volume cells. Emission/residue counts do not conserve physical mass.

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

This is a game with simplified material rules, not a scientific chemistry simulator. Reactions combine adjacency, approximate thermal ice melting, and finite particle lifetimes, without oxygen, pressure, or energy conservation. Short-lived flame gas rises away from burning fuel; procedural flame tongues stay rooted at active surfaces. Flames expire into empty space, while ash comes only from consumed fuel. No accounts, servers, paid APIs, or external persistence are used. Scenes are not saved across reloads. Fonts use Google Fonts with local fallbacks.
