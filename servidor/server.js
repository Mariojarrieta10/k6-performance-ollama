// Backend del framework: corre k6, guarda resultados, pide análisis a Ollama
// y sirve el dashboard. Sin dependencias: solo Node 18+.
//
//   GET  /api/health              -> k6 y Ollama disponibles
//   GET  /api/tests               -> pruebas k6 disponibles
//   GET  /api/runs                -> historial de corridas
//   GET  /api/runs/:id            -> detalle de una corrida
//   POST /api/runs                -> {prueba, rps?} lanza una corrida
//   POST /api/runs/:id/analyze    -> vuelve a pedir el análisis a Ollama
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { extraerMetricas } from './metricas.js';
import { estadoOllama } from './ollama.js';
import {
  ROOT, DIR_RESULTADOS, nuevoId, rutaCorrida, guardar, leer, listar, describirPruebas, analizarCorrida,
} from './corridas.js';

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || 'https://jsonplaceholder.typicode.com';
const DIR_DASHBOARD = path.join(ROOT, 'dashboard');
const MAX_COLA_STDOUT = 8000;

let corridaActiva = null; // solo una prueba a la vez: dos pruebas en paralelo se contaminan

// ---------- k6 ----------
function buscarK6() {
  const candidatos = [process.env.K6_BIN, 'k6', path.join(os.homedir(), '.local', 'bin', 'k6'), '/opt/homebrew/bin/k6', '/usr/local/bin/k6'].filter(Boolean);
  for (const bin of candidatos) {
    try {
      const v = execFileSync(bin, ['version'], { encoding: 'utf8', timeout: 5000 }).trim();
      return { disponible: true, bin, version: v.split('\n')[0] };
    } catch { /* siguiente */ }
  }
  return { disponible: false, motivo: 'k6 no está instalado o no está en el PATH (usa K6_BIN=/ruta/k6)' };
}

function ejecutarPrueba(run, k6) {
  const dir = rutaCorrida(run.id);
  const summaryPath = path.join(dir, 'summary.json');
  const script = path.join(ROOT, 'k6', 'pruebas', `${run.prueba}.js`);
  const env = {
    ...process.env,
    SUMMARY_PATH: summaryPath,
    BASE_URL,
    K6_NO_USAGE_REPORT: 'true',
    ...(run.parametros.rps ? { RPS: String(run.parametros.rps) } : {}),
  };

  const proc = spawn(k6.bin, ['run', '--quiet', script], { env, cwd: ROOT });
  let cola = '';
  const agregar = (b) => { cola = (cola + b.toString()).slice(-MAX_COLA_STDOUT); };
  proc.stdout.on('data', agregar);
  proc.stderr.on('data', agregar);

  proc.on('close', async (code) => {
    run.fin = new Date().toISOString();
    run.exit_code = code;
    run.salida = cola;
    // 0 = pasó, 99 = algún threshold falló (k6 igual escribió el resumen), otro = error
    run.estado = code === 0 ? 'paso' : code === 99 ? 'fallo_umbrales' : 'error';
    try {
      run.metricas = extraerMetricas(JSON.parse(fs.readFileSync(summaryPath, 'utf8')));
    } catch (e) {
      run.estado = 'error';
      run.error = `No se pudo leer el resumen de k6: ${e.message}`;
    }
    guardar(run);
    corridaActiva = null;
    if (run.metricas) await analizarCorrida(run);
  });

  proc.on('error', (e) => {
    run.estado = 'error';
    run.error = e.message;
    run.fin = new Date().toISOString();
    guardar(run);
    corridaActiva = null;
  });
}

// ---------- HTTP helpers ----------
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function leerBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('JSON inválido')); } });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

function servirEstatico(req, res) {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const archivo = path.normalize(path.join(DIR_DASHBOARD, url === '/' ? 'index.html' : url));
  if (!archivo.startsWith(DIR_DASHBOARD + path.sep)) return json(res, 403, { error: 'prohibido' });
  fs.readFile(archivo, (err, buf) => {
    if (err) return json(res, 404, { error: 'no encontrado' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(archivo)] || 'application/octet-stream' });
    res.end(buf);
  });
}

// ---------- rutas ----------
async function manejar(req, res) {
  const { pathname } = new URL(req.url, 'http://x');
  const m = pathname.match(/^\/api\/runs\/([\w-]+)(\/analyze)?$/);

  if (req.method === 'GET' && pathname === '/api/health') {
    const [k6, ollama] = [buscarK6(), await estadoOllama()];
    return json(res, 200, { k6, ollama, base_url: BASE_URL, corrida_activa: corridaActiva && corridaActiva.id });
  }
  if (req.method === 'GET' && pathname === '/api/tests') return json(res, 200, describirPruebas());
  if (req.method === 'GET' && pathname === '/api/runs') {
    // el listado va sin la salida de consola para que pese poco
    return json(res, 200, listar().map(({ salida, ...r }) => r));
  }

  if (req.method === 'POST' && pathname === '/api/runs') {
    const body = await leerBody(req);
    const prueba = String(body.prueba || '');
    if (!describirPruebas().some((p) => p.nombre === prueba)) return json(res, 400, { error: `prueba desconocida: ${prueba}` });
    if (corridaActiva) return json(res, 409, { error: `ya hay una corrida en ejecución: ${corridaActiva.id}` });
    const k6 = buscarK6();
    if (!k6.disponible) return json(res, 503, { error: k6.motivo });

    const rps = Number(body.rps);
    const run = {
      id: nuevoId(prueba),
      prueba,
      estado: 'ejecutando',
      inicio: new Date().toISOString(),
      parametros: { base_url: BASE_URL, ...(rps > 0 && rps <= 200 ? { rps } : {}) },
      k6_version: k6.version,
    };
    guardar(run);
    corridaActiva = run;
    ejecutarPrueba(run, k6);
    return json(res, 202, run);
  }

  if (m && req.method === 'GET' && !m[2]) {
    const run = leer(m[1]);
    return run ? json(res, 200, run) : json(res, 404, { error: 'corrida no encontrada' });
  }

  if (m && req.method === 'POST' && m[2]) {
    const run = leer(m[1]);
    if (!run) return json(res, 404, { error: 'corrida no encontrada' });
    if (!run.metricas) return json(res, 400, { error: 'la corrida no tiene métricas para analizar' });
    analizarCorrida(run); // en segundo plano; el dashboard hace polling
    return json(res, 202, { id: run.id, analisis: { estado: 'analizando' } });
  }

  if (pathname.startsWith('/api/')) return json(res, 404, { error: 'ruta no encontrada' });
  if (req.method === 'GET') return servirEstatico(req, res);
  return json(res, 405, { error: 'método no permitido' });
}

// Corridas que quedaron "ejecutando" o "analizando" porque el servidor se cayó
fs.mkdirSync(DIR_RESULTADOS, { recursive: true });
for (const run of listar()) {
  let cambio = false;
  if (run.estado === 'ejecutando') { run.estado = 'interrumpida'; cambio = true; }
  if (run.analisis && run.analisis.estado === 'analizando') { run.analisis = { estado: 'error', error: 'el servidor se reinició durante el análisis' }; cambio = true; }
  if (cambio) guardar(run);
}

http.createServer((req, res) => {
  manejar(req, res).catch((e) => json(res, 500, { error: e.message }));
}).listen(PORT, () => {
  const k6 = buscarK6();
  console.log(`Dashboard: http://localhost:${PORT}`);
  console.log(`k6: ${k6.disponible ? k6.version : 'NO instalado'} | API bajo prueba: ${BASE_URL}`);
});
