// Importa dos resúmenes de k6 de ejemplo (línea base y degradada) como corridas,
// para ver el dashboard y el análisis de Ollama sin tener k6 instalado.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, guardar, analizarCorrida } from '../servidor/corridas.js';
import { extraerMetricas } from '../servidor/metricas.js';

const ejemplos = [
  { archivo: 'carga_cerrada_base.json', haceMin: 60 },
  { archivo: 'carga_cerrada_degradada.json', haceMin: 10 },
];

const idDe = (fecha, prueba) =>
  `${fecha.toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')}-${prueba}`;

let ultima;
for (const { archivo, haceMin } of ejemplos) {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'ejemplos', archivo), 'utf8'));
  const metricas = extraerMetricas(data);
  const fin = new Date(Date.now() - haceMin * 60_000);
  const inicio = new Date(fin.getTime() - Math.round(metricas.duracion_s * 1000));
  const run = {
    id: idDe(inicio, 'carga_cerrada'),
    prueba: 'carga_cerrada',
    estado: metricas.umbrales_ok ? 'paso' : 'fallo_umbrales',
    inicio: inicio.toISOString(),
    fin: fin.toISOString(),
    parametros: { base_url: 'https://jsonplaceholder.typicode.com' },
    importada: true,
    origen: `ejemplos/${archivo}`,
    exit_code: metricas.umbrales_ok ? 0 : 99,
    metricas,
  };
  guardar(run);
  console.log(`✔ importada ${run.id} (${run.estado})`);
  ultima = run;
}

console.log('… pidiendo a Ollama el análisis de la corrida degradada (comparada con la base)');
const r = await analizarCorrida(ultima);
console.log(`Análisis: ${r.analisis.estado}${r.analisis.segundos ? ` en ${r.analisis.segundos}s` : ''}`);
if (r.analisis.texto) console.log('\n' + r.analisis.texto);
if (r.analisis.error) console.log('Motivo:', r.analisis.error);
