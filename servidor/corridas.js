// Persistencia de corridas: cada corrida vive en resultados/<id>/ con
//   run.json      -> estado, métricas extraídas, umbrales, análisis de la IA
//   summary.json  -> resumen crudo que escribe handleSummary de k6
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { estadoOllama, construirPrompt, analizar } from './ollama.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIR_RESULTADOS = path.join(ROOT, 'resultados');
export const DIR_PRUEBAS = path.join(ROOT, 'k6', 'pruebas');

export function nuevoId(prueba) {
  const t = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  return `${t}-${prueba}`;
}

export function rutaCorrida(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('id inválido');
  return path.join(DIR_RESULTADOS, id);
}

export function guardar(run) {
  const dir = rutaCorrida(run.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(run, null, 2));
}

export function leer(id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(rutaCorrida(id), 'run.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function listar() {
  if (!fs.existsSync(DIR_RESULTADOS)) return [];
  return fs.readdirSync(DIR_RESULTADOS)
    .map(leer)
    .filter(Boolean)
    .sort((a, b) => (b.inicio || '').localeCompare(a.inicio || ''));
}

// Línea base: la corrida terminada más reciente de la misma prueba, anterior a esta.
export function anteriorDe(run) {
  return listar().find((r) => r.id !== run.id && r.prueba === run.prueba && r.metricas && r.inicio < run.inicio) || null;
}

// La descripción de cada prueba sale del primer comentario del script k6.
export function describirPruebas() {
  return fs.readdirSync(DIR_PRUEBAS)
    .filter((f) => f.endsWith('.js'))
    .map((f) => {
      const texto = fs.readFileSync(path.join(DIR_PRUEBAS, f), 'utf8');
      const comentario = (texto.match(/^\/\/\s*(.+)$/m) || [])[1] || '';
      return { nombre: f.replace(/\.js$/, ''), archivo: `k6/pruebas/${f}`, descripcion: comentario.trim() };
    });
}

export async function analizarCorrida(run) {
  if (!run.metricas) return run;
  const ollama = await estadoOllama();
  if (!ollama.disponible) {
    run.analisis = { estado: 'no_disponible', error: ollama.motivo };
    guardar(run);
    return run;
  }
  run.analisis = { estado: 'analizando', modelo: ollama.modelo };
  guardar(run);
  try {
    const descripcion = (describirPruebas().find((p) => p.nombre === run.prueba) || {}).descripcion || '';
    const anterior = anteriorDe(run);
    const prompt = construirPrompt({ prueba: run.prueba, descripcion, metricas: run.metricas, anterior: anterior && anterior.metricas });
    const r = await analizar(prompt);
    run.analisis = { estado: 'listo', modelo: r.modelo, segundos: r.segundos, comparado_con: anterior ? anterior.id : null, texto: r.texto };
  } catch (e) {
    run.analisis = { estado: 'error', error: e.message };
  }
  guardar(run);
  return run;
}
