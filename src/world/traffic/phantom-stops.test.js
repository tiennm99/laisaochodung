import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DT } from '../../contracts/units.js';
import { trafficLightStates } from '../signals.js';
import { createTraffic, stepTraffic } from './index.js';
import { overlapsAt } from './moto-slots.js';

/** @typedef {import('../../contracts/map.js').GameMap} GameMap */
/** @typedef {import('./state.js').TrafficState} TrafficState */

/** @type {GameMap} */
const MAP = JSON.parse(readFileSync(new URL('../../../public/maps/osm-pasteur.json', import.meta.url), 'utf8'));
/** @type {import('../../contracts/traffic.js').TrafficParams} */
const PARAMS = JSON.parse(readFileSync(new URL('../../generated/traffic-params.json', import.meta.url), 'utf8'));
/** The ego parked off the road between the Pasteur junctions, so the ring keeps them full. */
const EGO = Object.freeze({ pos: { x: -40, z: -120 }, heading: 2.4, speed: 0, lengthM: 4.5, widthM: 1.8 });

const SEEDS = 6;
const SECONDS = 120;
/** A speed loss above this in one step is a stop no brake could make, m/s. */
const DROP_MPS = 3;

/**
 * Whether the rider's leader on its lane (the first agent ahead inside its speed-dependent
 * clearance) rides alongside: already level with it, their bodies apart sideways.
 * @param {TrafficState} st State.
 * @param {number} k Slot.
 * @returns {boolean} Alongside.
 */
function leaderAlongside(st, k) {
  const e = st.edge[k];
  const list = st.edgeAgents[e];
  const end = st.edgeCount[e];
  for (let i = list.indexOf(k) + 1; i < end; i += 1) {
    const o = list[i];
    if (!overlapsAt(st, k, st.lateral[k], o)) continue;
    const gap = st.s[o] - st.s[k] - (st.lengthM[o] + st.lengthM[k]) / 2;
    return gap < 0 && Math.abs(st.lateral[o] - st.lateral[k]) >= (st.widthM[o] + st.widthM[k]) / 2;
  }
  return false;
}

describe('motorbikes riding side by side', () => {
  it('do not stop dead for a neighbour that is alongside, not in the way', () => {
    let alongside = 0;
    let all = 0;
    let wrecks = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const st = createTraffic(MAP, PARAMS, seed);
      /** Speed and leader of each rider on a lane before the step, by spawn index. */
      const before = new Map();
      for (let i = 0; i < Math.round(SECONDS / DT); i += 1) {
        const t = i * DT;
        before.clear();
        for (let a = 0; a < st.activeCount; a += 1) {
          const k = st.active[a];
          if (!st.isMoto[k] || st.wreck[k] || st.v[k] <= DROP_MPS || st.graph.edges[st.edge[k]].kind !== 'lane') continue;
          before.set(st.spawnIndex[k], { v: st.v[k], beside: leaderAlongside(st, k) });
        }
        const step = stepTraffic(st, { ego: EGO, egoReset: false, scripted: [], lights: trafficLightStates(MAP, t), egoContacts: [], t });
        for (const inc of step.incidents) wrecks += inc.agentIds.length;
        for (let a = 0; a < st.activeCount; a += 1) {
          const k = st.active[a];
          const was = before.get(st.spawnIndex[k]);
          if (!was || st.wreck[k] || was.v - st.v[k] <= DROP_MPS) continue;
          all += 1;
          if (was.beside) alongside += 1;
        }
      }
    }
    console.log(`one-step stops of riders on lanes: ${all}, ${alongside} with the leader alongside; ${wrecks} wrecked`);
    // Measured 0; 71 when a leader alongside clamps the advance. The slack is for retuning, which
    // reshuffles the runs.
    expect(alongside).toBeLessThanOrEqual(4);
  }, 300_000);
});
