// Configuración compartida de las pruebas k6.
// Todo lo que cambia entre entornos llega por variables de entorno (__ENV).

import http from 'k6/http';
import { check, group } from 'k6';

export const BASE_URL = __ENV.BASE_URL || 'https://jsonplaceholder.typicode.com';

// SLOs del servicio expresados como thresholds de k6.
// Si uno falla, k6 termina con exit code 99 y el pipeline se pone en rojo.
export const THRESHOLDS = {
  http_req_failed: ['rate<0.01'],                    // menos de 1% de errores
  http_req_duration: ['p(95)<800', 'p(99)<1500'],   // latencia global
  'http_req_duration{endpoint:listar_posts}': ['p(95)<800'],
  'http_req_duration{endpoint:crear_post}': ['p(95)<1000'],
  checks: ['rate>0.99'],
};

const HEADERS = { 'Content-Type': 'application/json' };

// Flujo de usuario: 4 requests por iteración.
// Cada request lleva el tag "endpoint" para poder ponerle threshold propio.
export function flujoUsuario() {
  group('consultar contenido', () => {
    const lista = http.get(`${BASE_URL}/posts`, { tags: { endpoint: 'listar_posts' } });
    check(lista, {
      'listar: status 200': (r) => r.status === 200,
      'listar: trae 100 posts': (r) => Array.isArray(r.json()) && r.json().length === 100,
    });

    const detalle = http.get(`${BASE_URL}/posts/1`, { tags: { endpoint: 'detalle_post' } });
    check(detalle, {
      'detalle: status 200': (r) => r.status === 200,
      'detalle: id correcto': (r) => r.json('id') === 1,
    });

    const comentarios = http.get(`${BASE_URL}/comments?postId=1`, { tags: { endpoint: 'comentarios' } });
    check(comentarios, { 'comentarios: status 200': (r) => r.status === 200 });
  });

  group('crear contenido', () => {
    const body = JSON.stringify({ title: 'k6 perf', body: 'prueba de carga', userId: 1 });
    const creado = http.post(`${BASE_URL}/posts`, body, { headers: HEADERS, tags: { endpoint: 'crear_post' } });
    check(creado, {
      'crear: status 201': (r) => r.status === 201,
      'crear: devuelve id': (r) => r.json('id') !== undefined,
    });
  });
}

// k6 llama a handleSummary al final. Guardamos el resumen completo en JSON
// para que el backend lo lea y se lo pase a Ollama.
export function resumenJson(data) {
  const salida = { stdout: resumenTexto(data) };
  if (__ENV.SUMMARY_PATH) salida[__ENV.SUMMARY_PATH] = JSON.stringify(data, null, 2);
  return salida;
}

function resumenTexto(data) {
  const m = data.metrics;
  const d = m.http_req_duration ? m.http_req_duration.values : {};
  const f = m.http_req_failed ? m.http_req_failed.values.rate : 0;
  const r = m.http_reqs ? m.http_reqs.values.rate : 0;
  return [
    '',
    '=== Resumen ===',
    `p95: ${fmt(d['p(95)'])} ms | p90: ${fmt(d['p(90)'])} ms | avg: ${fmt(d.avg)} ms | max: ${fmt(d.max)} ms`,
    `rps: ${fmt(r)} | errores: ${(f * 100).toFixed(2)}%`,
    '',
  ].join('\n');
}

const fmt = (n) => (typeof n === 'number' ? n.toFixed(1) : '-');
