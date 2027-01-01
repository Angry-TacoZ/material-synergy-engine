export type State = 'Empty' | 'Solid' | 'Liquid' | 'Gas' | 'Powder';
export type Transition = { output: string; counter?: string };
export type Weakening = {
  startTemperature: number; endTemperature: number;
  hotStrength: number; depletedStrength?: number;
};
export type StressFailure = Transition & { compression: number; bending: number; interval: number; minCells: number; sectionRadius: number; limit: number; fraction: number; weakening?: Weakening };
/** Authored 60 Hz game units. Emission probabilities apply at the 20 Hz thermal cadence. */
export type Combustion = {
  ignitionPoint: number; exposureTicks: number; extinctionPoint: number;
  fuelLoad: number; burnRate: number; heatRelease: number; flameTemperature: number;
  flame: string; flameChance: number; smoke: string; smokeChance: number; residue: string; residueChance: number;
  remainingMass: number; extinguishers: readonly string[]; counter?: string;
};
export type MaterialDefinition = {
  key: string; name: string; state: State; density: number;
  thermal: { initialTemperature: number; capacity: number; conductivity: number; airTransfer: number; source?: boolean; radiates?: boolean; expansion?: number;
    flammability?: Transition; heatIgnition?: Transition & { point: number; holdTicks: number }; phaseChange?: Transition & { point: number; heat: number } };
  lifetime?: Transition & { min: number; range: number; spawnAbove?: { chance: number; output: string } };
  motion?: { pauseChance?: number; stepEvery?: number; diagonalFirstChance?: number };
  collision?: { hard: boolean };
  failure?: { impact?: Transition & { minRelativeSpeed: number }; stress?: StressFailure };
  displaceWhenTrapped?: boolean;
  combustion?: Combustion;
};
export type Selector = readonly string[] | { flammable: true };
export type ReactionRule = {
  inputs: { self: Selector; neighbor: Selector };
  conditions?: { minTemperature?: number; maxTemperature?: number; probability?: number };
  outputs: readonly { target: 'self' | 'neighbor' | 'empty-neighbor'; material: string | '$flammability' }[];
  counter?: string; stop?: boolean;
};
/** point is in model degrees (0 = 32 °F, 100 = 212 °F). One shared latent energy cost for both directions, in model units per cell. */
export type PhaseBoundary = {
  cold: string; hot: string; point: number; latentHeat: number;
  heatingCounter?: string; coolingCounter?: string;
  irreversible?: boolean; residue?: string;
};
export type PhaseStep = { output: number; residue?: number; point: number; latentHeat: number; counter?: string };
export type WorldConfig = { dynamicHeat?: boolean; phases?: readonly PhaseBoundary[]; materials: readonly MaterialDefinition[]; reactions: readonly ReactionRule[]; counters?: readonly string[] };
export type CompiledRule = Omit<ReactionRule, 'inputs' | 'outputs'> & { outputs: readonly { target: 'self' | 'neighbor' | 'empty-neighbor'; material: number }[] };

/** Registry order assigns runtime IDs. Slot zero is the sole empty-space sentinel. */
export function compileConfig(input: WorldConfig) {
  const config = structuredClone(input);
  const materials = config.materials;
  if (!materials.length || materials.length > 256 || materials[0].state !== 'Empty' || materials.slice(1).some(m => m.state === 'Empty')) throw new Error('Config requires one empty material at slot zero and at most 256 materials');
  const ids = new Map<string, number>();
  const finite = (value: number, label: string, min = 0) => { if (!Number.isFinite(value) || value < min) throw new Error(`Invalid ${label}`); };
  const probability = (value: number | undefined) => { if (value !== undefined) { finite(value, 'probability'); if (value > 1) throw new Error('Invalid probability'); } };
  for (const [id, m] of materials.entries()) {
    if (!m.key || ids.has(m.key)) throw new Error(`Duplicate or empty material key: ${m.key}`);
    ids.set(m.key, id);
    if (!['Empty', 'Solid', 'Liquid', 'Gas', 'Powder'].includes(m.state)) throw new Error('Invalid material state');
    finite(m.density, 'density', id ? Number.MIN_VALUE : 0);
    if (!id && m.density !== 0) throw new Error('Empty-space density must be zero');
    if (!m.thermal) throw new Error('Missing thermal settings for ' + m.key);
    finite(m.thermal.initialTemperature, 'temperature', -Infinity);
    finite(m.thermal.capacity, 'capacity', Number.MIN_VALUE); finite(m.thermal.conductivity, 'conductivity'); finite(m.thermal.airTransfer, 'air transfer');
    if (m.thermal.expansion !== undefined) {
      finite(m.thermal.expansion, 'expansion');
      if (m.state !== 'Liquid') throw new Error('Thermal expansion requires a liquid');
    }
    if (m.thermal.radiates && m.thermal.source) throw new Error('Finite radiators cannot be fixed sources');
    if (m.thermal.phaseChange) { finite(m.thermal.phaseChange.point, 'phase point', -Infinity); finite(m.thermal.phaseChange.heat, 'phase heat', Number.MIN_VALUE); }
    if (m.thermal.heatIgnition) { finite(m.thermal.heatIgnition.point, 'ignition point', -Infinity); if (!Number.isInteger(m.thermal.heatIgnition.holdTicks) || m.thermal.heatIgnition.holdTicks < 1 || m.thermal.heatIgnition.holdTicks > 65535) throw new Error('Invalid ignition hold ticks'); }
    const burn = m.combustion;
    if (burn) {
      if (m.state === 'Empty' || m.thermal.heatIgnition || m.thermal.flammability) throw new Error('Combustion cannot coexist with replacement ignition');
      for (const value of [burn.ignitionPoint, burn.extinctionPoint, burn.flameTemperature]) finite(value, 'combustion temperature');
      if (burn.extinctionPoint >= burn.ignitionPoint || burn.flameTemperature <= burn.ignitionPoint) throw new Error('Invalid combustion temperature range');
      for (const value of [burn.fuelLoad, burn.burnRate, burn.heatRelease]) finite(value, 'combustion fuel/heat', Number.MIN_VALUE);
      if (!Number.isInteger(burn.exposureTicks) || burn.exposureTicks < 1 || burn.exposureTicks > 65535) throw new Error('Invalid combustion exposure');
      for (const value of [burn.flameChance, burn.smokeChance, burn.residueChance, burn.remainingMass]) finite(value, 'combustion fraction');
      probability(burn.flameChance); probability(burn.smokeChance); probability(burn.residueChance); probability(burn.remainingMass);
      if (burn.remainingMass <= 0) throw new Error('Invalid remaining mass');
    }
    if (m.lifetime) { for (const v of [m.lifetime.min, m.lifetime.range]) if (!Number.isInteger(v) || v < 0) throw new Error('Invalid lifetime'); if (m.lifetime.min + m.lifetime.range > 65535) throw new Error('Lifetime exceeds storage'); probability(m.lifetime.spawnAbove?.chance); }
    probability(m.motion?.pauseChance); probability(m.motion?.diagonalFirstChance);
    if (m.motion?.stepEvery !== undefined && (!Number.isInteger(m.motion.stepEvery) || m.motion.stepEvery < 1)) throw new Error('Invalid motion interval');
    if (m.failure?.impact) finite(m.failure.impact.minRelativeSpeed, 'impact threshold');
    const stress = m.failure?.stress;
    const weakening = stress?.weakening;
    if (weakening !== undefined) {
      if (!weakening || m.state !== 'Solid') throw new Error('Weakening requires a solid');
      finite(weakening.startTemperature, 'weakening start', -Infinity);
      finite(weakening.endTemperature, 'weakening end', -Infinity);
      if (weakening.endTemperature <= weakening.startTemperature) throw new Error('Invalid weakening range');
      if (weakening.depletedStrength !== undefined && !burn) throw new Error('Fuel weakening requires combustion');
      for (const fraction of [weakening.hotStrength, weakening.depletedStrength === undefined ? 1 : weakening.depletedStrength]) {
        finite(fraction, 'strength fraction', Number.MIN_VALUE);
        if (fraction > 1) throw new Error('Invalid strength fraction');
      }
    }
    if (stress) { for (const v of [stress.compression, stress.bending, stress.fraction]) finite(v, 'strength', Number.MIN_VALUE); for (const v of [stress.interval, stress.minCells, stress.sectionRadius, stress.limit]) if (!Number.isInteger(v) || v < 1) throw new Error('Invalid stress limits'); }
  }
  const materialId = (key: string) => { const id = ids.get(key); if (id === undefined) throw new Error(`Unknown material: ${key}`); return id; };
  const counters = new Set(config.counters);
  for (const m of materials) for (const t of [m.thermal.flammability, m.thermal.heatIgnition, m.thermal.phaseChange, m.lifetime, m.failure?.impact, m.failure?.stress]) if (t) { materialId(t.output); if (t.counter) counters.add(t.counter); }
  for (const m of materials) if (m.lifetime?.spawnAbove) materialId(m.lifetime.spawnAbove.output);
  for (const m of materials) if (m.combustion) {
    const burn = m.combustion;
    for (const key of [burn.flame, burn.smoke, burn.residue, ...burn.extinguishers]) materialId(key);
    for (const key of [burn.flame, burn.smoke]) if (materials[materialId(key)].state !== 'Gas') throw new Error('Combustion emissions must be gases');
    if (burn.residue === m.key) throw new Error('Combustion residue must differ from fuel');
    if (burn.counter) counters.add(burn.counter);
  }
  const phases = materials.map((): { up?: PhaseStep; down?: PhaseStep } => ({}));
  const rank = { Empty: 0, Solid: 1, Powder: 1, Liquid: 2, Gas: 3 };
  for (const boundary of config.phases ?? []) {
    const { point, latentHeat, heatingCounter, coolingCounter, irreversible } = boundary;
    const cold = materialId(boundary.cold), hot = materialId(boundary.hot);
    finite(point, 'phase point', -Infinity);
    finite(latentHeat, 'latent heat', Number.MIN_VALUE);
    if (!cold || !hot || cold === hot || [cold, hot].some(id => materials[id].combustion || materials[id].thermal.source || materials[id].thermal.phaseChange))
      throw new Error('Invalid phase participants');
    if (rank[materials[cold].state] > rank[materials[hot].state])
      throw new Error('Inverted phase states');
    if (phases[cold].up || (!irreversible && phases[hot].down)) throw new Error('Ambiguous phase boundary');
    if (irreversible && coolingCounter) throw new Error('Irreversible phase has no cooling counter');
    const residue = boundary.residue === undefined ? undefined : materialId(boundary.residue);
    if (residue !== undefined && (!irreversible || !residue || residue === cold || residue === hot))
      throw new Error('Phase residue requires an irreversible transition and a separate material');
    phases[cold].up = { output: hot, point, latentHeat, counter: heatingCounter, residue };
    if (!irreversible) phases[hot].down = { output: cold, point, latentHeat, counter: coolingCounter };
    if (heatingCounter) counters.add(heatingCounter);
    if (coolingCounter) counters.add(coolingCounter);
  }
  for (const { up, down } of phases) {
    if (up && phases[up.output].up && phases[up.output].up!.point <= up.point)
      throw new Error('Heating thresholds must increase');
    if (up && down && down.point >= up.point) throw new Error('Phase points must increase');
  }
  const matches = (selector: Selector) => {
    if (Array.isArray(selector)) return selector.map(materialId);
    if (!selector || !('flammable' in selector) || selector.flammable !== true) throw new Error('Invalid reaction selector');
    return materials.flatMap((m, id) => m.thermal.flammability ? [id] : []);
  };
  const rules: CompiledRule[][][] = materials.map(() => materials.map(() => []));
  for (const rule of config.reactions) {
    probability(rule.conditions?.probability);
    for (const value of [rule.conditions?.minTemperature, rule.conditions?.maxTemperature]) if (value !== undefined) finite(value, 'reaction temperature', -Infinity);
    if (rule.conditions?.minTemperature !== undefined && rule.conditions?.maxTemperature !== undefined && rule.conditions.minTemperature > rule.conditions.maxTemperature) throw new Error('Invalid reaction temperature range');
    for (const output of rule.outputs) {
      if (!['self', 'neighbor', 'empty-neighbor'].includes(output.target)) throw new Error('Invalid reaction output target');
      if (output.material !== '$flammability') materialId(output.material);
    }
    if (rule.counter) counters.add(rule.counter);
    for (const self of matches(rule.inputs.self)) for (const neighbor of matches(rule.inputs.neighbor)) {
      const outputs = rule.outputs.map(o => {
        const key = o.material === '$flammability' ? materials[neighbor].thermal.flammability?.output : o.material;
        if (!key) throw new Error('Flammability output requires a flammable neighbor');
        return { target: o.target, material: materialId(key) };
      });
      rules[self][neighbor].push({ ...rule, outputs });
    }
  }
  const actors = rules.map(neighbors => neighbors.some(list => list.length));
  // A caller can reuse or edit its source data without changing a running world.
  const freeze = (value: unknown): void => { if (value && typeof value === 'object' && !Object.isFrozen(value)) { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } };
  freeze(phases); freeze(materials); freeze(rules); freeze(actors);
  const dynamicHeat = Object.freeze(materials.map((m, id) => !!(config.dynamicHeat || phases[id].up || phases[id].down || m.thermal.radiates)));
  return { materials, phases, dynamicHeat, rules, actors, materialId, counters: Object.fromEntries([...counters].map(c => [c, 0])) as Record<string, number> };
}
