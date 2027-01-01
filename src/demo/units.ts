import { CELSIUS_ZERO_K } from '../engine/physical';

const foot = .3048, pound = .45359237, inch = foot / 12;
const poundForce = pound * 9.80665;
// Each scale is the SI amount in one display unit. Temperatures use a separate offset.
export const scales = {
  Temperature: { '°F': 5 / 9, '°C': 1, K: 1 },
  Distance: { ft: foot, in: inch, m: 1, cm: .01 },
  Mass: { lb: pound, oz: pound / 16, kg: 1, g: .001 },
  Density: { 'lb/ft³': pound / foot ** 3, 'kg/m³': 1 },
  Speed: { mph: 1609.344 / 3600, 'km/h': 1 / 3.6, 'm/s': 1 },
  Pressure: { psi: poundForce / inch ** 2, kPa: 1000, Pa: 1 },
  Energy: { BTU: 1055.05585262, kJ: 1000, J: 1 },
  Volume: { 'US gal': .003785411784, L: .001, 'm³': 1 },
  Force: { lbf: poundForce, N: 1 },
};
export type Quantity = keyof typeof scales;
export type Units = { [K in Quantity]: keyof typeof scales[K] };
const si: Units = { Temperature: 'K', Distance: 'm', Mass: 'kg', Density: 'kg/m³', Speed: 'm/s',
  Pressure: 'Pa', Energy: 'J', Volume: 'm³', Force: 'N' };
export const presets = {
  'US Customary': { Temperature: '°F', Distance: 'ft', Mass: 'lb', Density: 'lb/ft³', Speed: 'mph',
    Pressure: 'psi', Energy: 'BTU', Volume: 'US gal', Force: 'lbf' },
  Metric: { ...si, Temperature: '°C', Speed: 'km/h', Pressure: 'kPa', Energy: 'kJ', Volume: 'L' },
  'Scientific (SI)': si,
} satisfies Record<string, Units>;

export function convert(value: number, quantity: Quantity, units: Units) {
  const unit = units[quantity];
  const scale = (scales[quantity] as Record<string, number>)[unit];
  if (unit === '°C' || unit === '°F') return (value - CELSIUS_ZERO_K) / scale + (unit === '°F' ? 32 : 0);
  return value / scale;
}

export function format(value: number, quantity: Quantity, units: Units) {
  const number = convert(value, quantity, units);
  const options = quantity === 'Temperature' ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 5 };
  return number.toLocaleString('en-US', options) + ' ' + units[quantity];
}
