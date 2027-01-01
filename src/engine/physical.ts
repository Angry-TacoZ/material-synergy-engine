/** SI quantities. Axes follow the lab: right, down, into the scene. */
export type Vector3 = Readonly<{ x: number; y: number; z: number }>;
export const TICKS_PER_SECOND = 60;
export const CELSIUS_ZERO_K = 273.15;
const EARTH_GRAVITY = 9.81;
// Preserve the lab's original 0.06 cells/tick² at 60 Hz. Never derive scale from the canvas.
const DEFAULT_EDGE = EARTH_GRAVITY / TICKS_PER_SECOND ** 2 / .06;

export type WorldSettings = {
  cellSizeM?: number;
  thicknessM?: number;
  gravityMps2?: number;
  ambientK?: number;
  pressurePa?: number;
  /** Supply only when the authored thermal capacities have a known energy scale. */
  joulesPerHeatUnit?: number;
};

export function physicalWorld(settings: WorldSettings = {}) {
  const { cellSizeM = DEFAULT_EDGE, thicknessM = cellSizeM, gravityMps2 = EARTH_GRAVITY,
    ambientK = CELSIUS_ZERO_K, pressurePa = 101325, joulesPerHeatUnit } = settings;
  const volumeM3 = cellSizeM ** 2 * thicknessM;
  const gravityPerTick = gravityMps2 / TICKS_PER_SECOND ** 2 / cellSizeM;
  for (const [key, value] of Object.entries({ cellSizeM, thicknessM, volumeM3, joulesPerHeatUnit })) {
    if (value !== undefined && (!Number.isFinite(value) || value <= 0))
      throw new RangeError('Invalid world setting: ' + key);
  }
  for (const [key, value] of Object.entries({ gravityMps2, gravityPerTick, ambientK, pressurePa })) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError('Invalid world setting: ' + key);
  }
  // Approximate dry air at the reference pressure and temperature.
  if (ambientK === 0 && pressurePa > 0) throw new RangeError('Positive pressure requires positive ambientK');
  const airDensityKgM3 = pressurePa === 0 ? 0 : pressurePa / (287.05 * ambientK);
  if (!Number.isFinite(airDensityKgM3)) throw new RangeError('Invalid atmospheric density');
  return Object.freeze({ airDensityKgM3, cellSizeM, thicknessM, volumeM3, gravityMps2, gravityPerTick,
    ambientK, pressurePa, joulesPerHeatUnit,
    centerM(x: number, y: number, z = 0): Vector3 {
      return { x: (x + .5) * cellSizeM, y: (y + .5) * cellSizeM, z: (z + .5) * thicknessM };
    },
  });
}

/** Caller supplies the same energy reference and system boundary for all three inventories. */
export type Inventory = { massKg: number; momentumKgMps: Vector3; energyJ: number };
export function balance(before: Inventory, after: Inventory, netInput: Inventory): Inventory {
  const delta = (a: number, b: number, input: number) => {
    const residual = b - a - input;
    if (![a, b, input, residual].every(Number.isFinite)) throw new RangeError('Invalid conservation quantity');
    return residual;
  };
  const component = (axis: keyof Vector3) =>
    delta(before.momentumKgMps[axis], after.momentumKgMps[axis], netInput.momentumKgMps[axis]);
  return {
    massKg: delta(before.massKg, after.massKg, netInput.massKg),
    momentumKgMps: { x: component('x'), y: component('y'), z: component('z') },
    energyJ: delta(before.energyJ, after.energyJ, netInput.energyJ),
  };
}
