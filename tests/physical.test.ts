import test from 'node:test';
import assert from 'node:assert/strict';
import { balance, physicalWorld, Simulation as Engine, type WorldSettings } from '../src/engine/index.ts';
import { Simulation, M, labConfig } from '../src/simulation.ts';
import { convert, presets } from '../src/demo/units.ts';

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} vs ${expected}`);
}
const world = (settings: WorldSettings = {}) =>
  new Engine({ ...labConfig, world: { cellSizeM: .1, thicknessM: .2, ...settings } }, 3, 10);

test('fixed-depth slices have SI volumes and centers on all three axes', () => {
  const s = world();
  near(s.world.volumeM3, .002);
  const p = s.world.centerM(1, 3, 2);
  near(p.x, .15); near(p.y, .35); near(p.z, .5);
  assert.equal(physicalWorld().gravityPerTick, .06);
  assert.equal(s.world.pressurePa, 101325);
  assert.ok(Object.isFrozen(s.world));
});

test('reject impossible scales, absolute temperatures, pressures and conversion factors', () => {
  for (const patch of [{ cellSizeM: 0 }, { cellSizeM: 1e200 }, { thicknessM: NaN },
    { ambientK: -1 }, { pressurePa: -1 }, { gravityMps2: Infinity }, { joulesPerHeatUnit: -1 }])
    assert.throws(() => world(patch), RangeError);
});

test('paint, overwrite, erase, fill and clear distinguish edits from internal mass changes', () => {
  const s = world();
  s.set(.5, 1, M.Water);
  s.set(NaN, 1, M.Water);
  s.paint(1, 1, 0, M.Water);
  near(s.accounting().netEditedKg, 2);
  s.set(1, 1, M.Glass);
  near(s.accounting().massKg, 5);
  near(s.accounting().netEditedKg, 5);
  s.paint(1, 1, 0, M.Empty);
  near(s.accounting().netEditedKg, 0);
  s.fill(M.Water); near(s.accounting().netEditedKg, 60);
  s.fill(M.Sand); near(s.accounting().massResidualKg, 0);
  s.clear(); near(s.accounting().netEditedKg, 0);
  s.set(0, 9, M.Salt); s.set(1, 9, M.Water); s.step();
  assert.equal(s.reactions.dissolving, 1);
  near(s.accounting().massResidualKg, -4.26);
});

test('a gas leaving the top is a recorded export', () => {
  const s = world();
  s.set(1, 0, M.Smoke);
  for (let t = 0; t < 20; t++) s.step();
  near(s.accounting().escapedKg, .002);
  near(s.accounting().massResidualKg, 0);
  s.clear(); near(s.accounting().escapedKg, 0);
});

test('solid speed, momentum and kinetic energy follow configured acceleration in free fall', () => {
  const s = world({ gravityMps2: 6 });
  s.set(1, 0, M.Glass);
  near(s.accounting().gravitationalJ, 5 * 6 * .95);
  for (let i = 0; i < 10; i++) s.step();
  const a = s.accounting();
  near(a.timeS, 1 / 6);
  near(a.solidMomentumYKgMps, 5);
  near(a.solidVerticalKineticJ, 2.5);
  near(a.massResidualKg, 0);
  const zero = world({ gravityMps2: 0 });
  zero.set(1, 0, M.Glass); zero.step();
  near(zero.accounting().solidMomentumYKgMps, 0);
});

test('ambient is absolute, heat stays in model units until explicitly calibrated', () => {
  const s = world({ ambientK: 293.15, joulesPerHeatUnit: 3 });
  s.set(1, 9, M.Glass);
  near(s.temperatureAt(0, 0), 20);
  near(s.temperatureKAt(0, 0), 293.15);
  assert.throws(() => s.temperatureKAt(-1, 0), RangeError);
  for (let i = 0; i < 3; i++) s.step();
  near(s.accounting().thermalJ!, s.accounting().thermalUnits * 3);
  assert.ok(s.accounting().thermalUnits > 0);
  assert.equal(world().accounting().thermalJ, null);
});

test('balance subtracts signed inputs and exposes every unaccounted component', () => {
  const a = { massKg: 5, momentumKgMps: { x: 1, y: 2, z: 3 }, energyJ: 20 };
  const input = { massKg: -1, momentumKgMps: { x: 2, y: -1, z: 1 }, energyJ: 10 };
  const b = { massKg: 4, momentumKgMps: { x: 3, y: 1, z: 4 }, energyJ: 30 };
  assert.deepEqual(balance(a, b, input), { massKg: 0, momentumKgMps: { x: 0, y: 0, z: 0 }, energyJ: 0 });
  b.energyJ -= 3; b.momentumKgMps.z++;
  assert.equal(balance(a, b, input).energyJ, -3);
  assert.equal(balance(a, b, input).momentumKgMps.z, 1);
  assert.throws(() => balance(a, { ...b, massKg: NaN }, input), RangeError);
});

test('US, metric and scientific conversions cover all displayed quantities', () => {
  const us = presets['US Customary'];
  near(convert(273.15, 'Temperature', us), 32);
  near(convert(373.15, 'Temperature', us), 212);
  near(convert(273.15, 'Temperature', presets.Metric), 0);
  near(convert(273.15, 'Temperature', presets['Scientific (SI)']), 273.15);
  near(convert(.3048, 'Distance', us), 1);
  near(convert(.45359237, 'Mass', us), 1);
  near(convert(1000, 'Density', us), 62.4279605761);
  near(convert(.44704, 'Speed', us), 1);
  near(convert(6894.757293168, 'Pressure', us), 1);
  near(convert(1055.05585262, 'Energy', us), 1);
  near(convert(.003785411784, 'Volume', us), 1);
  near(convert(4.44822161526, 'Force', us), 1);
});

test('observing the accounting does not change a replay', () => {
  const a = new Simulation(), b = new Simulation();
  a.load('shatter'); b.load('shatter');
  for (let i=0; i<120; i++) { a.accounting(); a.step(); b.step(); }
  assert.deepEqual(a.copyCells(), b.copyCells());
  assert.deepEqual(a.temperature, b.temperature);
  assert.deepEqual(a.reactions, b.reactions);
});

test('all lab states accelerate together in vacuum, including live gravity transitions', () => {
  for (const type of [M.Stone, M.Water, M.Oil, M.Sand, M.Lava, M.Smoke, M.Steam]) {
    const s = new Engine({ ...labConfig, world: { cellSizeM: .05, pressurePa: 0, gravityMps2: 0 } }, 1, 400);
    s.set(0, 10, type);
    const mass = s.accounting().massKg;
    let velocity = 0, distance = 0;
    for (const gravity of [0, 1.62, 3.71, 9.81, 0, 19.62, 6.25]) {
      s.setGravity(gravity);
      for (let t = 0; t < 10; t++) {
        s.step();
        distance += velocity / 60 + .5 * gravity / 3600;
        velocity += gravity / 60;
        const a = s.accounting();
        near(a.momentumYKgMps!, mass * velocity);
        near(a.verticalKineticJ!, .5 * mass * velocity ** 2);
        assert.ok(Math.abs((s.copyCells().indexOf(type) - 10) * .05 - distance) < .050001);
        near(a.massResidualKg, 0);
      }
    }
  }
});

test('zero gravity stops acceleration, pressure-driven buoyancy depends on ambient air density', () => {
  const s = new Simulation(1, 120);
  s.setGravity(0); s.set(0, 60, M.Smoke);
  for (let i=0; i<20; i++) s.step();
  assert.equal(s.getCell(60), M.Smoke);
  s.setGravity(9.81);
  for (let i=0; i<20; i++) s.step();
  assert.ok(s.copyCells().indexOf(M.Smoke)<60);
  const momentum = s.accounting().momentumYKgMps!;
  s.setGravity(0);
  for (let i=0; i<10; i++) s.step();
  near(s.accounting().momentumYKgMps!, momentum);
  const heavyGas = new Engine({ ...labConfig, world: { pressurePa: 10000 } }, 1, 120);
  heavyGas.set(0, 60, M.Smoke);
  for (let i=0; i<20; i++) heavyGas.step();
  assert.ok(heavyGas.copyCells().indexOf(M.Smoke)>60);
});

test('changing gravity rechecks an unchanged load and invalid settings leave the world intact', () => {
  const config = structuredClone(labConfig);
  Object.assign(config.materials[M.Wood].failure!.stress!, { compression: .5, interval: 1 });
  const s = new Engine(config, 5, 8);
  for (let y=0; y<8; y++) s.set(2, y, M.Wood);
  s.step(); assert.equal(s.reactions.woodFracture, 0);
  for (const g of [NaN, Infinity, -1]) assert.throws(() => s.setGravity(g), RangeError);
  assert.equal(s.world.gravityMps2, 9.81);
  s.setGravity(19.62); s.step();
  assert.ok(s.reactions.woodFracture > 0);
  s.clear();
  assert.equal(s.world.gravityMps2, 19.62);
  near(s.accounting().momentumYKgMps!, 0);
});

test('a solid has no buoyant lift at zero gravity and accelerates upward when gravity returns', () => {
  const s = new Simulation(7, 50); s.setGravity(0); s.fill(M.Water); s.set(3, 25, M.Wood);
  for (let i=0; i<20; i++) s.step();
  assert.equal(s.getCell(25*7+3), M.Wood);
  s.setGravity(3.71);
  for (let i=0; i<20; i++) s.step();
  assert.ok(s.copyCells().indexOf(M.Wood)<25*7+3);
});

test('changing the field accounts for potential energy without injecting momentum', () => {
  const s = world({gravityMps2: 0});
  s.set(0, 0, M.Glass);
  s.setGravity(6);
  const a = s.accounting();
  near(a.gravityChangeJ, 5 * 6 * .95);
  near(a.momentumYKgMps!, 0);
  near(a.gravitationalJ, a.gravityChangeJ);
  s.setGravity(2);
  near(s.accounting().gravityChangeJ, 5 * 2 * .95);
  s.clear();
  near(s.accounting().gravityChangeJ, 0);
});

test('fast objects cannot skip a single-cell barrier', () => {
  for (const type of [M.Wood, M.Sand, M.Water]) {
    const s = new Engine({ ...labConfig, world: { gravityMps2: 100, cellSizeM: .01 } }, 1, 80);
    s.set(0, 0, type); s.set(0, 39, M.Concrete);
    s.set(0, 79, M.Stone);
    // Anchor the barrier on a full column.
    for (let y=40; y<79; y++) s.set(0, y, M.Concrete);
    for (let t=0; t<15; t++) s.step();
    assert.equal(s.getCell(38), type);
    near(s.accounting().massResidualKg, 0);
  }
});

test('resting glass never accumulates a free-fall impact against its support', () => {
  for (const y of [2, 3]) {
    const s = new Simulation(3, 4);
    if (y === 2) s.set(1, 3, M.Concrete);
    s.set(1, y, M.Glass);
    for (const gravity of [1.62, 9.81, 100, 0]) {
      s.setGravity(gravity);
      for (let t = 0; t < 10; t++) s.step();
      assert.equal(s.getCell(y * 3 + 1), M.Glass);
      near(s.accounting().verticalKineticJ!, 0);
    }
  }
});

test('a floor stops vertical motion before a fluid spreads sideways', () => {
  for (const type of [M.Water, M.Smoke]) {
    const s = new Engine({ ...labConfig, world: { pressurePa: 0, gravityMps2: 100 } }, 3, 2);
    s.set(1, 0, type);
    for (let t = 0; t < 10; t++) {
      s.step();
      if (s.copyCells().indexOf(type) % 3 !== 1) break;
    }
    const index = s.copyCells().indexOf(type);
    assert.ok(index === 3 || index === 5);
    near(s.accounting().momentumYKgMps!, 0);
    s.setGravity(0);
    s.step();
    assert.equal(s.getCell(index), type);
  }
});
