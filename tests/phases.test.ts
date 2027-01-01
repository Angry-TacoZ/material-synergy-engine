import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation as Engine, type MaterialDefinition, type WorldConfig } from '../src/engine/index.ts';
import { THERMAL_INTERVAL } from '../src/engine/thermal.ts';
import { Simulation, M, labConfig } from '../src/simulation.ts';

const step = (s: Engine, ticks: number) => { for (let t = 0; t < ticks; t++) s.step(); };
function experiment(): WorldConfig {
  const material = (key: string, state: MaterialDefinition['state'], capacity: number): MaterialDefinition => ({
    key, name: key, state, density: state === 'Empty' ? 0 : 1,
    thermal: { initialTemperature: 0, capacity, conductivity: .1, airTransfer: 0 },
  });
  return {
    materials: [material('void', 'Empty', 1), material('X-solid', 'Solid', 2),
      material('X-liquid', 'Liquid', 4), material('X-vapor', 'Gas', 1), material('block', 'Solid', 10)],
    reactions: [],
    phases: [
      { cold: 'X-solid', hot: 'X-liquid', point: 10, latentHeat: 20 },
      { cold: 'X-liquid', hot: 'X-vapor', point: 30, latentHeat: 60 },
    ],
  };
}

test('an unnamed substance crosses two boundaries in either direction without contact rules', () => {
  const s = new Engine(experiment(), 1, 1);
  s.set(0, 0, 1);
  // 2*10 + 20 + 4*20 + 60 + 1*5 = 185 model energy units.
  s.addHeat(0, 0, 185);
  assert.equal(s.getCell(0), 3); assert.equal(s.temperature[0], 35);
  s.addHeat(0, 0, -185);
  assert.equal(s.getCell(0), 1); assert.equal(s.temperature[0], 0);
  assert.equal(s.latentEnergyAt(0, 0), 0);
});

test('partial boiling and condensation can reverse without losing latent energy', () => {
  const s = new Simulation(1, 1);
  s.set(0, 0, M.Water);
  s.addHeat(0, 0, 700);
  assert.equal(s.getCell(0), M.Water); assert.equal(s.temperature[0], 100);
  assert.equal(s.latentEnergyAt(0, 0), 300);
  assert.deepEqual(s.phaseProgressAt(0, 0), { target: 'Steam', fraction: .5 });
  s.addHeat(0, 0, -340);
  assert.equal(s.temperature[0], 90); assert.equal(s.latentEnergyAt(0, 0), 0);
  s.addHeat(0, 0, 640);
  assert.equal(s.getCell(0), M.Steam);
  s.addHeat(0, 0, -500);
  assert.equal(s.temperature[0], 100); assert.equal(s.latentEnergyAt(0, 0), -500);
  s.addHeat(0, 0, 520);
  assert.equal(s.temperature[0], 120);
  s.addHeat(0, 0, -1060);
  assert.equal(s.getCell(0), M.Ice);
  assert.equal(s.reactions.freezing, 1); assert.equal(s.reactions.condensation, 1);
  s.addHeat(0, 0, 40);
  assert.equal(s.getCell(0), M.Water); assert.equal(s.reactions.melting, 1);
});

test('isolated finite contact conserves energy through a phase change without an active air source', () => {
  const s = new Engine(experiment(), 2, 1);
  s.set(0, 0, 4); s.set(1, 0, 1);
  s.temperature[0] = 25;
  for (let n = 0; n < 200; n++) {
    step(s, 3);
    const t = s.temperature[1];
    const energy = s.getCell(1) === 1 ? 2 * t : 40 + 4 * (t - 10);
    assert.ok(Math.abs(10 * s.temperature[0] + energy + s.latentEnergyAt(1, 0) - 250) < .001);
  }
  assert.equal(s.getCell(1), 2); assert.ok(s.temperature[0] < 25);
});

test('insulated steam survives past its former lifetime', () => {
  const config = structuredClone(labConfig);
  config.materials[M.Steam].thermal.conductivity = 0;
  const s = new Engine(config, 3, 3);
  s.fill(M.Glass); s.set(1, 1, M.Steam); step(s, 1000);
  assert.equal(s.getCell(4), M.Steam); assert.equal(s.reactions.condensation, 0);
});

test('warm water rises carrying its latent energy and leaves cooler water below', () => {
  const s = new Simulation(1, 2);
  s.fill(M.Water); s.addHeat(0, 1, 500); s.step();
  assert.equal(s.temperature[0], 100); assert.equal(s.temperature[1], 0);
  assert.equal(s.latentEnergyAt(0, 0), 100); assert.equal(s.latentEnergyAt(0, 1), 0);
  s.clear(); assert.equal(s.latentEnergyAt(0, 0), 0);
});

test('boiling separates salt only when there is room for both products', () => {
  const s = new Simulation(2, 1);
  s.fill(M.Saltwater); s.addHeat(0, 0, 1020);
  assert.equal(s.getCell(0), M.Saltwater);
  assert.equal(s.phaseProgressAt(0, 0)?.blocked, true);
  s.set(1, 0, M.Empty); s.addHeat(0, 0, 0);
  assert.equal(s.getCell(0), M.Steam); assert.equal(s.getCell(1), M.Salt);
});

test('boiler conducts through an intact glass layer without a lava-water reaction', () => {
  const s = new Simulation(); s.load('boiler');
  const before = s.counts();
  step(s, 450);
  assert.ok(s.reactions.boiling > 0); assert.ok(s.counts().Steam > 0);
  assert.equal(s.counts().Glass, before.Glass);
  assert.equal(s.counts().Water + s.counts().Steam, before.Water);
  for (let x = 59; x < 181; x++) assert.equal(s.getCell(111 * s.width + x), M.Glass);
});

test('invalid boundaries, inputs and incompatible settings fail early', () => {
  for (const patch of [{ hot: 'unknown' }, { cold: 'void' }, { point: 30 }, { latentHeat: 0 },
    { point: NaN }, { hot: 'X-solid' }, { residue: 'block' }]) {
    const c = experiment(); Object.assign(c.phases![0], patch);
    assert.throws(() => new Engine(c));
  }
  const c = experiment();
  c.phases = [...c.phases!, c.phases![0]];
  assert.throws(() => new Engine(c), /Ambiguous/);
  const s = new Engine(experiment(), 1, 1);
  assert.equal(s.addHeat(0, 0, 1), false);
  assert.throws(() => s.addHeat(0, 0, NaN), RangeError);
});

test('multiple air receivers share only the energy lost by one finite emitter', () => {
  for (const receivers of [1, 6, 30]) {
    const c = experiment();
    c.phases = [];
    Object.assign(c.materials[1].thermal, { initialTemperature: 1200, capacity: 16, radiates: true, airTransfer: .045, conductivity: 0 });
    Object.assign(c.materials[4].thermal, { airTransfer: .16, conductivity: 0 });
    const s = new Engine(c, 32, 2);
    s.set(0, 1, 1);
    for (let x = 2; x < receivers + 2; x++) s.set(x, 1, 4);
    for (let n = 0; n < 100; n++) {
      step(s, 3);
      const gained = s.temperature.slice(34).reduce((sum, t) => sum + 10 * t, 0);
      assert.ok(gained > 0 && gained <= 16 * (1200 - s.temperature[32]) + .05);
    }
  }
});

test('dissolving salt carries partial boiling energy into the hotter brine boundary', () => {
  const s = new Simulation(2, 1);
  s.set(0, 0, M.Salt); s.set(1, 0, M.Water);
  s.addHeat(1, 0, 700); s.step();
  assert.equal(s.getCell(1), M.Saltwater);
  assert.equal(s.temperature[1], 105);
  assert.equal(s.latentEnergyAt(1, 0), 280);
  s.addHeat(1, 0, 320);
  assert.equal(s.getCell(1), M.Steam);
});

test('falling solid releases stored heat into debris with a different capacity', () => {
  const c = experiment();
  c.materials[4].collision = { hard: true };
  c.materials[1].failure = { impact: { minRelativeSpeed: .5, output: 'block', counter: 'break' } };
  c.materials[1].thermal.conductivity = 0;
  const s = new Engine(c, 1, 40);
  s.set(0, 39, 4); s.set(0, 2, 1); s.addHeat(0, 2, 30);
  assert.equal(s.latentEnergyAt(0, 2), 10);
  for (let t = 0; t < 100 && !s.reactions.break; t++) s.step();
  assert.equal(s.reactions.break, 1);
  assert.equal(s.temperature[38], 3);
});

test('signed heat melts a legacy cell immediately without any sources', () => {
  const c = experiment(); c.phases = [];
  c.materials[1].thermal.phaseChange = { point: 0, heat: 40, output: 'X-liquid', counter: 'melted' };
  const s = new Engine(c, 1, 1); s.fill(1);
  s.addHeat(0, 0, 30); assert.equal(s.latentEnergyAt(0, 0), 30);
  s.addHeat(0, 0, 70); assert.equal(s.getCell(0), 2);
  step(s, 20); assert.equal(s.reactions.melted, 1);
  assert.equal(s.temperature[0], 15);
});

test('unused boundaries leave legacy contact and air rates unchanged', () => {
  const run = (enabled: boolean) => {
    const c = experiment(); c.phases = enabled ? [c.phases![1]] : [];
    Object.assign(c.materials[1].thermal, { source: true, initialTemperature: 600, conductivity: 1 });
    Object.assign(c.materials[4].thermal, { capacity: 2, airTransfer: .6, conductivity: 1 });
    const s = new Engine(c, 2, 1); s.set(0, 0, 1); s.set(1, 0, 4);
    step(s, 9); return s.temperature[1];
  };
  assert.equal(run(true), run(false));
});

test('combustion, inverted phases and absent thermal settings give configuration errors', () => {
  const c = structuredClone(labConfig);
  c.phases = [{ cold: 'wood', hot: 'steam', point: 100, latentHeat: 40 }];
  assert.throws(() => new Engine(c), /participants/);
  c.phases = [{ cold: 'steam', hot: 'water', point: 100, latentHeat: 40 }];
  assert.throws(() => new Engine(c), /Inverted/);
  Reflect.deleteProperty(c.materials[M.Water], 'thermal');
  assert.throws(() => new Engine(c), /Missing thermal/);
});

test('a loaded support transfers pending fusion heat into fractured rubble', () => {
  const c = structuredClone(labConfig);
  c.phases = [...c.phases!, { cold: 'concrete', hot: 'lava', point: 10, latentHeat: 100, irreversible: true }];
  for (const type of [M.Concrete, M.Rubble]) {
    Object.assign(c.materials[type].thermal, { conductivity: 0, airTransfer: 0 });
  }
  const s = new Engine(c, 80, 80);
  for (let x = 0; x < 80; x++) s.set(x, 79, M.Glass);
  for (let y = 35; y < 79; y++) {
    for (let x = y < 40 ? 10 : 35; x < (y < 40 ? 60 : 36); x++) {
      s.set(x, y, M.Concrete);
      s.addHeat(x, y, 50);
    }
  }
  assert.ok(s.latentEnergyAt(35, 60) > 0);
  for (let t = 0; t < 120 && !s.reactions.fracture; t++) s.step();
  assert.ok(s.counts().Rubble > 0);
  for (let i = 0; i < s.temperature.length; i++) if (s.getCell(i) === M.Rubble)
    assert.equal(s.temperature[i] * c.materials[M.Rubble].thermal.capacity, 50);
});

test('stock glass carries its remaining heat into lower-capacity shards on impact', () => {
  const s = new Simulation(1, 40);
  s.set(0, 0, M.Glass);
  s.set(0, 39, M.Concrete);
  s.addHeat(0, 0, 200);
  const energy = () => s.temperature.reduce((sum, temp, i) =>
    sum + temp * labConfig.materials[s.getCell(i)].thermal.capacity, 0);

  // Allow air cooling during the fall. Isolate impact between thermal updates.
  let before = 0;
  while (!s.reactions.shattering && s.ticks < 100) {
    before = energy();
    s.step();
  }
  assert.equal(s.reactions.shattering, 1);
  assert.equal(s.getCell(38), M.Shards);
  assert.notEqual(s.ticks % THERMAL_INTERVAL, 0);
  assert.ok(before > 0 && before < 200);
  assert.equal(energy(), before);
});
