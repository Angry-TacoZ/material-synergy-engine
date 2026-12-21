import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation as Engine, type MaterialDefinition, type WorldConfig } from '../src/engine/index.ts';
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
