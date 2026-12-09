// Integración con Ollama (modelo local). La IA NO decide si la prueba pasa:
// eso ya lo decidieron los thresholds de k6. La IA explica, compara y sugiere.

export const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';

export async function estadoOllama() {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return { disponible: false, modelo: OLLAMA_MODEL, motivo: `HTTP ${r.status}` };
    const { models = [] } = await r.json();
    const instalado = models.some((m) => m.name === OLLAMA_MODEL);
    return {
      disponible: instalado,
      modelo: OLLAMA_MODEL,
      motivo: instalado ? null : `El modelo ${OLLAMA_MODEL} no está descargado (ollama pull ${OLLAMA_MODEL})`,
    };
  } catch {
    return { disponible: false, modelo: OLLAMA_MODEL, motivo: 'Ollama no responde (¿corriste "ollama serve"?)' };
  }
}

export function construirPrompt({ prueba, descripcion, metricas, anterior }) {
  const comparacion = anterior
    ? `\nCorrida anterior de la misma prueba (línea base):\n${JSON.stringify(resumenCorto(anterior), null, 2)}\n`
    : '\nNo hay corrida anterior de esta prueba para comparar.\n';

  return `Eres un ingeniero de performance senior. Analiza el resultado de una prueba de carga hecha con k6
contra una API REST pública de pruebas (JSONPlaceholder). Responde SIEMPRE en español, claro y concreto.

Prueba: ${prueba} — ${descripcion}
Veredicto de los thresholds (ya calculado por k6, no lo cambies): ${metricas.umbrales_ok ? 'PASÓ' : 'FALLÓ'}

Métricas de la corrida:
${JSON.stringify(metricas, null, 2)}
${comparacion}
Reglas:
- Usa los percentiles (p95, p99) como referencia principal, no el promedio.
- Cita los números exactos de las métricas; no inventes datos que no estén arriba.
- Si hay dropped_iterations > 0, explica que el sistema no sostuvo la tasa pedida.
- Si hay comparación, di si mejoró o empeoró y en qué porcentaje aproximado.
- Recuerda que es una API pública compartida: parte de la latencia es red e internet.

Formato de respuesta (markdown, máximo 250 palabras):
## Resumen
Una o dos frases con el estado general.
## Hallazgos
- 3 a 5 viñetas con los datos más relevantes.
## Posibles causas
- 2 o 3 hipótesis.
## Recomendaciones
- 2 o 3 acciones concretas (umbrales, escenarios, monitoreo).`;
}

function resumenCorto(m) {
  return {
    latencia_ms: m.latencia_ms, rps: m.requests && m.requests.rps,
    error_rate: m.error_rate, dropped_iterations: m.dropped_iterations, umbrales_ok: m.umbrales_ok,
  };
}

export async function analizar(prompt) {
  const inicio = Date.now();
  const r = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      prompt,
      stream: false,
      options: { temperature: 0.2, num_ctx: 8192 },
    }),
    signal: AbortSignal.timeout(Number(process.env.OLLAMA_TIMEOUT_MS || 180000)),
  });
  if (!r.ok) throw new Error(`Ollama respondió HTTP ${r.status}: ${await r.text()}`);
  const json = await r.json();
  return { texto: (json.response || '').trim(), modelo: OLLAMA_MODEL, segundos: Math.round((Date.now() - inicio) / 100) / 10 };
}
