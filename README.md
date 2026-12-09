# Framework de performance · k6 + Ollama + Dashboard (Clase 50)

Pruebas de carga contra una API pública de práctica ([JSONPlaceholder](https://jsonplaceholder.typicode.com)),
un backend en Node que **ejecuta k6, guarda cada corrida y le pide a un LLM local (Ollama) que la analice**,
y un dashboard para ver los resultados y compararlos con la corrida anterior.

> **La IA explica, los umbrales deciden.** El veredicto PASA/FALLA sale de los *thresholds* de k6
> (código de salida 99 = umbral roto). Ollama solo interpreta los números y propone hipótesis.

## Arquitectura

```
dashboard (HTML/JS, SVG)  ──HTTP──>  servidor/server.js  ──spawn──>  k6 run k6/pruebas/<prueba>.js
        ▲                                 │                               │
        │ polling 2s                      │  lee summary.json  <──────────┘ (handleSummary)
        │                                 ▼
        └──────────────  resultados/<id>/run.json  <── metricas.js (extrae p95, errores, umbrales…)
                                          │
                                          └──> ollama.js ──> http://localhost:11434 (qwen2.5:3b)
                                               (compara con la corrida anterior de la misma prueba)
```

| Carpeta | Qué hay |
|---|---|
| `k6/lib/config.js` | URL base, **umbrales (SLOs)** y el flujo de usuario con `tags` por endpoint y `checks` |
| `k6/pruebas/` | `smoke`, `carga_cerrada`, `carga_abierta`, `estres` |
| `servidor/` | API + ejecución de k6 + extracción de métricas + prompt a Ollama (sin dependencias) |
| `dashboard/` | KPIs, umbrales, p95 por endpoint, tendencia, análisis de la IA, salida de k6 |
| `ejemplos/` | Dos resúmenes de k6 (base y degradada) para la demo sin k6 |
| `resultados/` | Una carpeta por corrida (`run.json`, `summary.json`, `k6.log`) |

## Modelo de carga: cerrado vs abierto

- **Cerrado** (`carga_cerrada`, VUs/stages): N usuarios virtuales repiten el flujo. Si la API se pone lenta,
  *bajan* las peticiones por segundo → la lentitud se esconde.
- **Abierto** (`carga_abierta`, `constant-arrival-rate`): llegan X iteraciones por segundo pase lo que pase.
  Si el sistema no da abasto aparecen `dropped_iterations` → la lentitud se ve. Más parecido al tráfico real.
- **Estrés** (`ramping-arrival-rate`): escalones de tasa para ver dónde empieza a degradar.
  Al ser una API pública y compartida la carga se mantiene baja (máx. ~16 rps). **No la martillen.**

## Requisitos

1. **Node 18+** (sin `npm install`: no hay dependencias).
2. **k6** — <https://grafana.com/docs/k6/latest/set-up/install-k6/>
   - macOS: `brew install k6`, o descargar el binario del release oficial de GitHub (`grafana/k6`).
3. **Ollama** con un modelo: `ollama pull qwen2.5:3b` (configurable).

Variables de entorno opcionales:

| Variable | Default |
|---|---|
| `PORT` | `3000` |
| `BASE_URL` | `https://jsonplaceholder.typicode.com` |
| `OLLAMA_URL` | `http://localhost:11434` |
| `OLLAMA_MODEL` | `qwen2.5:3b` |
| `OLLAMA_TIMEOUT_MS` | `180000` |

## Cómo correrlo

```bash
npm start                 # dashboard en http://localhost:3000
```

Desde el dashboard: elegir la prueba → **Ejecutar**. Al terminar k6, la corrida se guarda y Ollama la analiza
(comparándola con la anterior de la misma prueba). El botón **Re-analizar** vuelve a pedir el análisis.

Sin k6, para ver el flujo completo:

```bash
npm run demo              # importa ejemplos/ (base + degradada) y pide el análisis a Ollama
```

k6 directo por consola:

```bash
npm run smoke
npm run carga:cerrada
RPS=10 npm run carga:abierta
npm run estres
```

## API del backend

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/health` | k6 y Ollama disponibles, corrida activa |
| GET | `/api/tests` | Pruebas disponibles (descripción = primer comentario del archivo) |
| GET | `/api/runs` | Historial de corridas |
| POST | `/api/runs` | `{ "prueba": "smoke", "rps": 8 }` → lanza k6 (409 si ya hay una corriendo) |
| GET | `/api/runs/:id` | Detalle con métricas, umbrales, checks y análisis |
| POST | `/api/runs/:id/analyze` | Re-analizar con Ollama |

## Ideas para la clase

- Correr `carga_cerrada` dos veces y ver cómo la IA compara contra la corrida anterior.
- Bajar un umbral en `k6/lib/config.js` (p. ej. `p(95)<200`) y ver cómo cambia el veredicto **sin** que la IA decida.
- Comparar `carga_cerrada` vs `carga_abierta` con la misma tasa aproximada.
- Discutir: ¿qué afirmaciones del análisis de la IA se pueden verificar con los números del dashboard?
