import { z } from 'zod';

// Exact fixed-point arithmetic using BigInt scaled by 10,000 (4 decimal places, matching NUMERIC(19,4))
const SCALE = 10000n;

export const moneyStringSchema = z.string().regex(/^\d+(\.\d{1,4})?$/, 'Invalid decimal money format');

export function toScaled(amountStr: string): bigint {
  const [whole, frac = ''] = amountStr.trim().split('.');
  const paddedFrac = (frac + '0000').slice(0, 4);
  return BigInt(whole) * SCALE + BigInt(paddedFrac);
}

export function fromScaled(scaled: bigint): string {
  const sign = scaled < 0n ? '-' : '';
  const abs = scaled < 0n ? -scaled : scaled;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(4, '0');
  return `${sign}${whole}.${frac}`;
}
