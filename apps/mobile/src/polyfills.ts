import { getRandomValues } from 'expo-crypto';

// Core (noble, ethers) needs crypto.getRandomValues. Hermes does not provide
// it, so back it with the OS secure random source via expo-crypto.
const g = globalThis as { crypto?: { getRandomValues?: unknown } };
if (!g.crypto) g.crypto = {};
if (!g.crypto.getRandomValues) g.crypto.getRandomValues = getRandomValues;
