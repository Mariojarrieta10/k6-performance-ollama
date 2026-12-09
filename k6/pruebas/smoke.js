// SMOKE: 1 usuario, 30 segundos. ¿El sistema responde y los scripts funcionan?
// Siempre se corre antes que cualquier otra prueba.
import { sleep } from 'k6';
import { THRESHOLDS, flujoUsuario, resumenJson } from '../lib/config.js';

export const options = {
  vus: 1,
  duration: '30s',
  thresholds: THRESHOLDS,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
  flujoUsuario();
  sleep(1);
}

export function handleSummary(data) {
  return resumenJson(data);
}
