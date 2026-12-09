// CARGA - MODELO ABIERTO (constant-arrival-rate): llegan N iteraciones por segundo
// sin importar cuánto tarde el servidor. Si no alcanzan los VUs, k6 cuenta
// "dropped_iterations": esa es la señal de que el sistema no aguanta la tasa.
//
// Cálculo del rate: cada iteración hace 4 requests.
//   Objetivo ~8 rps  ->  rate = 8 / 4 = 2 iteraciones por segundo.
import { THRESHOLDS, flujoUsuario, resumenJson } from '../lib/config.js';

const RPS_OBJETIVO = Number(__ENV.RPS || 8);
const REQUESTS_POR_ITERACION = 4;

export const options = {
  scenarios: {
    tasa_constante: {
      executor: 'constant-arrival-rate',
      rate: Math.max(1, Math.round(RPS_OBJETIVO / REQUESTS_POR_ITERACION)),
      timeUnit: '1s',
      duration: '1m',
      preAllocatedVUs: 5,
      maxVUs: 20,
    },
  },
  thresholds: {
    ...THRESHOLDS,
    dropped_iterations: ['count<5'], // si se pierden iteraciones, el sistema no aguanta
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
  flujoUsuario(); // sin sleep: el ritmo lo pone el executor
}

export function handleSummary(data) {
  return resumenJson(data);
}
