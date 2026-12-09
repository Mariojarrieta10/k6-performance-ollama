// ESTRÉS: subimos la tasa por escalones para ver dónde empieza a degradar.
// Es una API pública y compartida: mantenemos la carga baja (máx ~16 rps).
// En un sistema propio, aquí se sube hasta encontrar el punto de quiebre.
import { THRESHOLDS, flujoUsuario, resumenJson } from '../lib/config.js';

export const options = {
  scenarios: {
    escalones: {
      executor: 'ramping-arrival-rate',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: 10,
      maxVUs: 30,
      stages: [
        { duration: '20s', target: 1 },
        { duration: '20s', target: 2 },
        { duration: '20s', target: 3 },
        { duration: '20s', target: 4 },
        { duration: '10s', target: 0 },
      ],
    },
  },
  thresholds: {
    ...THRESHOLDS,
    dropped_iterations: ['count<10'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
  flujoUsuario();
}

export function handleSummary(data) {
  return resumenJson(data);
}
