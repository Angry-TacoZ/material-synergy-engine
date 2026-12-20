import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation as Engine, type WorldConfig } from '../src/engine/index.ts';
import { Simulation, M, labConfig } from '../src/simulation.ts';
import { stressFailures } from '../src/engine/fracture.ts';

function post() {
  const config: WorldConfig = structuredClone(labConfig);
  const wood = config.materials[M.Wood];
  wood.thermal.conductivity = wood.thermal.airTransfer = 0;
  // Eight cells exert 8 × 0.65 × 0.06 = 0.312 units on the foot.
  Object.assign(wood.failure!.stress!, { compression: .5, interval: 1 });
  const sim = new Engine(config, 5, 8);
  for (let y = 0; y < 8; y++) sim.set(2, y, M.Wood);
  return sim;
}

test('a hot spot breaks an otherwise cached support before ignition', () => {
  const s = post();
  s.step();
  assert.equal(s.strengthAt(2, 7), 1);
  assert.equal(s.strengthAt(0, 7), null);
  assert.equal(s.strengthAt(-1, 7), null);
  s.temperature[37] = 330; // Halfway through the weakening interval, below ignition.
  assert.ok(Math.abs(s.strengthAt(2, 7)! - .54) < 1e-6);
  assert.equal(s.strengthAt(2, 6), 1);
  s.step();
  assert.equal(s.reactions.woodFracture, 1);
  assert.equal(s.getCell(37), M.Splinters);
  assert.equal(s.temperature[37], 330);
  assert.equal(s.reactions.ignition, 0);
  assert.equal(s.counts().Wood, 7);
});

test('cooling reverses heat loss, but depleted wood stays weaker and debris retains fuel', () => {
  const s = post();
  s.temperature[37] = 900;
  assert.ok(Math.abs(s.strengthAt(2, 7)! - .08) < 1e-6);
  s.temperature[37] = 0;
  s.step();
  assert.equal(s.strengthAt(2, 7), 1);
  assert.equal(s.reactions.woodFracture, 0);
  s.fuel[37] = .25;
  assert.ok(Math.abs(s.strengthAt(2, 7)! - .3625) < 1e-6);
  s.step();
  assert.equal(s.getCell(37), M.Splinters);
  assert.equal(s.fuel[37], .25);
});

test('splinters retain accumulated ignition exposure across fracture', () => {
  const s = post();
  s.temperature[37] = 400;
  s['ignitionExposure'][37] = 50;
  s.step();
  assert.equal(s.getCell(37), M.Splinters);
  assert.equal(s['ignitionExposure'][37], 51);
  assert.equal(s.burning[37], 0);
});

test('burning splinters continue combustion across fracture', () => {
  const s = post();
  s.temperature[37] = 650;
  s.burning[37] = .5;
  s.fuel[37] = .75;
  s.step();
  assert.equal(s.getCell(37), M.Splinters);
  assert.equal(s.burning[37], .5);
  s.step(); s.step();
  assert.ok(s.fuel[37] < .75);
});

test('local weakening also affects bending and needs sufficient load', () => {
  const strength = { ...labConfig.materials[M.Wood].failure!.stress!, bending: 5, compression: 1e6 };
  const beam = (mass: number, factor: number) =>
    stressFailures([0, 1, 2], 3, [0], mass, strength, 1, i => i === 0 ? factor : 1);
  assert.deepEqual(beam(1, 1), []);
  assert.deepEqual(beam(.1, .5), []);
  assert.deepEqual(beam(1, .5), [0]);
});

test('invalid weakening curves fail at construction', () => {
  for (const patch of [{ startTemperature: 540 }, { endTemperature: NaN }, { hotStrength: 0 },
    { hotStrength: 1.1 }, { depletedStrength: -1 }, { depletedStrength: Infinity }]) {
    const config = structuredClone(labConfig);
    Object.assign(config.materials[M.Wood].failure!.stress!.weakening!, patch);
    assert.throws(() => new Engine(config), /weakening|strength/);
  }
  const config = structuredClone(labConfig);
  delete config.materials[M.Wood].combustion;
  assert.throws(() => new Engine(config), /requires combustion/);
  delete config.materials[M.Wood].failure!.stress!.weakening!.depletedStrength;
  assert.doesNotThrow(() => new Engine(config));
});

test('Heat a support releases only the heated load with both posts initially intact', () => {
  const s = new Simulation();
  s.load('timber');
  const original = s.counts().Wood;
  for (let t = 0; t < 120; t++) s.step();
  assert.equal(s.bodyAt(60, 65)?.minY, 64);
  assert.equal(s.bodyAt(180, 65), null);
  assert.ok(s.bodySummaries().some(b => b.material === 'Stone' && b.minX === 150 && b.minY > 64));
  assert.equal(s.bodyAt(60, 100)?.cells, original / 2);
  assert.ok(s.reactions.woodFracture > 0);
  assert.equal(s.counts().Wood + s.counts().Splinters, original);
});
