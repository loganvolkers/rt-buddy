import type { Preview } from '@storybook/react-native-web-vite';

// Make every render reproducible for screenshot tests: a clock that starts at
// a fixed time and a seeded random source (keys, salts and nonces come out the
// same each time). `new Date()` stays fixed; `Date.now()` ticks on from the
// fixed time so animations (which measure elapsed time with it) still run.
// This only exists in the web Storybook, never in the app.
const FIXED_NOW = Date.parse('2024-03-01T19:00:00Z');
const RealDate = Date;
const started = performance.now();
class FixedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(FIXED_NOW);
    else super(...(args as [string]));
  }
  static override now() {
    return FIXED_NOW + Math.floor(performance.now() - started);
  }
}
(globalThis as { Date: DateConstructor }).Date = FixedDate as unknown as DateConstructor;

let seed = 0x2545f491;
function next() {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
}
Object.defineProperty(globalThis.crypto, 'getRandomValues', {
  configurable: true,
  value: <T extends ArrayBufferView>(arr: T): T => {
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    for (let i = 0; i < bytes.length; i++) bytes[i] = next() & 0xff;
    return arr;
  },
});

const preview: Preview = {
  parameters: {
    layout: 'fullscreen',
    a11y: { test: 'error' },
  },
  beforeEach: () => {
    seed = 0x2545f491;
  },
};

export default preview;
