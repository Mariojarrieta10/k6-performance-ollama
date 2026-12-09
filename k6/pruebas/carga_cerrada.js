// CARGA - MODELO CERRADO (VUs): un número fijo de usuarios virtuales.
// Ojo: si el servidor se pone lento, los VUs esperan y el throughput BAJA solo.
// Eso puede esconder el problema (coordinated omission).
import { sleep } from 'k6';
import { THRESHOLDS, flujoUsuario, resumenJson } from '../lib/config.js';

export const options = {
  stages: [
    { duration: '20s', target: 5 },  // rampa de subida
    { duration: '1m', target: 5 },   // carga sostenida
    { duration: '10s', target: 0 },  // rampa de bajada
  ],
  thresholds: THRESHOLDS,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
  flujoUsuario();
  sleep(1); // think time del usuario
}

export function handleSummary(data) {
  return resumenJson(data);
}
