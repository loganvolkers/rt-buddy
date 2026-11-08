// Check confirmed proofs in a case against a public Bitcoin block explorer,
// and fail if a proof has stayed pending far longer than Bitcoin needs.
// Test-only: the app itself never contacts a block explorer.
import { readFileSync } from 'node:fs';

const EXPLORER = process.env.BLOCK_EXPLORER ?? 'https://blockstream.info/api';
const MAX_PENDING_HOURS = Number(process.env.MAX_PENDING_HOURS ?? 30);
const m = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const atts = m.items.flatMap((i) => [...i.attestations, ...i.derived.flatMap((d) => d.attestations)]);

async function get(path, json) {
  const res = await fetch(`${EXPLORER}${path}`, { headers: { 'User-Agent': 'rt-buddy-ci' } });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return json ? res.json() : (await res.text()).trim();
}

let failures = 0;
let checked = 0;
for (const a of atts) {
  const ageHours = (Date.now() - Date.parse(a.signedAt)) / 3.6e6;
  if (a.ots.status === 'confirmed') {
    for (const claim of a.ots.bitcoin ?? []) {
      const hash = await get(`/block-height/${claim.height}`, false);
      const block = await get(`/block/${hash}`, true);
      const ok = block.merkle_root === claim.merkleRoot;
      checked++;
      if (!ok) failures++;
      console.log(`${ok ? 'OK  ' : 'FAIL'} ${a.path}: block ${claim.height} merkle root ${ok ? 'matches' : `is ${block.merkle_root}, proof claims ${claim.merkleRoot}`}`);
    }
  } else if (a.ots.status === 'pending' && ageHours > MAX_PENDING_HOURS) {
    failures++;
    console.log(`::error::${a.path} still pending after ${ageHours.toFixed(0)} hours (${a.ots.lastError ?? 'no error recorded'})`);
  } else {
    console.log(`     ${a.path}: ${a.ots.status}, ${ageHours.toFixed(1)} h old`);
  }
}
console.log(`${checked} Bitcoin attestation(s) checked against ${EXPLORER}.`);
process.exit(failures ? 1 : 0);
