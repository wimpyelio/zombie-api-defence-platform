/**
 * Copyright 2024-2026 [Your Full Name]
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * -------------------------------------------------------------------------
 * ZAD Risk Index (RI) formula and related scoring logic in this file are
 * original work by [Your Full Name].
 * Formula: RI = (S × E) × (V / A)
 * Attribution required when reused or referenced.
 * -------------------------------------------------------------------------
 */
import {
  EndpointRaw,
  Endpoint,
  VulnWeights,
  DEFAULT_VULN_WEIGHTS,
  RIBand,
  RIBreakdown,
  LifecycleState,
} from './types.js';
import { computeV } from './vulnerability.js';

/**
 * Compute Risk Index (RI) = (S × E) × (V / A)
 *
 * S = Sensitivity [0-1], E = Exposure [0-1], V = Vulnerability composite, A = Age (months)
 * RI captures: risk per unit of neglect. High S×E + high V + low A = immediate danger.
 */
export function computeRI(ep: EndpointRaw, weights: VulnWeights = DEFAULT_VULN_WEIGHTS): number {
  const se = ep.s * ep.e;
  const v = computeV(ep, weights);
  const a = Math.max(ep.a, 0.1); // Avoid division by zero, minimum 0.1 months

  const ri = se * (v / a);
  return parseFloat(ri.toFixed(3));
}

/**
 * Map RI to risk band
 */
export function getRIBand(ri: number): RIBand {
  if (ri >= 2.5) return 'Critical';
  if (ri >= 1.0) return 'High';
  if (ri >= 0.4) return 'Medium';
  return 'Low';
}

/**
 * Get color for RI band (for UI)
 */
export function getRIColor(ri: number): string {
  const band = getRIBand(ri);
  switch (band) {
    case 'Critical':
      return '#dc2626'; // red-600
    case 'High':
      return '#ea580c'; // orange-600
    case 'Medium':
      return '#ca8a04'; // yellow-600
    case 'Low':
      return '#16a34a'; // green-600
  }
}

/**
 * Full RI breakdown with all components
 */
export function computeRIBreakdown(
  ep: Endpoint,
  weights: VulnWeights = DEFAULT_VULN_WEIGHTS
): RIBreakdown {
  const v = computeV(ep, weights);
  const seProduct = ep.s * ep.e;
  const a = Math.max(ep.a, 0.1);
  const vOverA = v / a;
  const ri = computeRI(ep, weights);
  const band = getRIBand(ri);

  // Zombie + PCI + RI > 0.8 = AUTO response
  const isZombie = computeState(ep) === 'zombie';
  const isPCI = ep.pci;
  const autoResponse = isZombie && isPCI && ri > 0.8;

  // RI > 2.5 = P0 escalation
  const p0Escalation = ri > 2.5;

  return {
    endpoint: ep as Endpoint,
    seProduct: parseFloat(seProduct.toFixed(3)),
    v,
    a,
    vOverA: parseFloat(vOverA.toFixed(3)),
    ri,
    band,
    riBand: band, // Alias for interface
    autoResponse,
    p0Escalation,
  };
}

/**
 * Compute lifecycle state from raw endpoint data
 */
export function computeState(ep: EndpointRaw): LifecycleState {
  // Dead/Stale traffic + no owner = zombie
  if ((ep.trafficTrend === 'dead' || ep.trafficTrend === 'stale') && !ep.ownerActive) {
    return 'zombie';
  }

  // Explicit sunset header = deprecated
  if (ep.sunsetHeader) {
    return 'deprecated';
  }

  // No owner + no recent traffic = orphaned
  if (!ep.ownerActive && (ep.trafficTrend === 'stale' || ep.trafficTrend === 'dead')) {
    return 'orphaned';
  }

  return 'active';
}

/**
 * Predict zombie date based on decay probability and traffic trend
 * Simple linear extrapolation: if decayProb > 0.5 and traffic declining, estimate
 */
export function predictedZombieDate(ep: EndpointRaw): string | null {
  const state = computeState(ep);
  if (state === 'zombie' || ep.decayProb < 0.5) return null;

  const monthsToZombie = Math.max(1, Math.round(12 * (1 - ep.decayProb)));
  const date = new Date();
  date.setMonth(date.getMonth() + monthsToZombie);
  const isoString = date.toISOString().split('T')[0];
  return isoString ?? null;
}
