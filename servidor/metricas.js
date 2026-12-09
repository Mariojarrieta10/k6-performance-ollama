// Convierte el JSON que genera handleSummary de k6 en un resumen compacto:
// lo que muestra el dashboard y lo que recibe Ollama.

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

function valores(data, nombre) {
  const m = data.metrics && data.metrics[nombre];
  return m ? m.values || {} : null;
}

function umbrales(data) {
  const lista = [];
  for (const [metrica, m] of Object.entries(data.metrics || {})) {
    if (!m.thresholds) continue;
    for (const [expresion, r] of Object.entries(m.thresholds)) {
      lista.push({ metrica, expresion, ok: Boolean(r.ok) });
    }
  }
  return lista;
}

// Las submétricas con tag aparecen como "http_req_duration{endpoint:listar_posts}".
function porEndpoint(data) {
  const salida = [];
  for (const [nombre, m] of Object.entries(data.metrics || {})) {
    const match = nombre.match(/^http_req_duration\{endpoint:(.+)\}$/);
    if (!match) continue;
    const v = m.values || {};
    salida.push({ endpoint: match[1], avg: num(v.avg), p90: num(v['p(90)']), p95: num(v['p(95)']), max: num(v.max) });
  }
  return salida;
}

function checks(grupo, acumulado = []) {
  if (!grupo) return acumulado;
  for (const c of grupo.checks || []) {
    acumulado.push({ nombre: c.name, grupo: grupo.name || '', ok: c.passes, fallos: c.fails });
  }
  for (const g of grupo.groups || []) checks(g, acumulado);
  return acumulado;
}

export function extraerMetricas(data) {
  const d = valores(data, 'http_req_duration') || {};
  const reqs = valores(data, 'http_reqs') || {};
  const fallidos = valores(data, 'http_req_failed') || {};
  const chk = valores(data, 'checks') || {};
  const iter = valores(data, 'iterations') || {};
  const dropped = valores(data, 'dropped_iterations');
  const vus = valores(data, 'vus_max') || {};
  const lista = umbrales(data);

  return {
    duracion_s: num((data.state && data.state.testRunDurationMs) / 1000),
    latencia_ms: {
      avg: num(d.avg), min: num(d.min), med: num(d.med), p90: num(d['p(90)']),
      p95: num(d['p(95)']), p99: num(d['p(99)']), max: num(d.max),
    },
    requests: { total: reqs.count ?? null, rps: num(reqs.rate) },
    error_rate: num(fallidos.rate),
    checks_rate: num(chk.rate),
    iteraciones: { total: iter.count ?? null, por_segundo: num(iter.rate) },
    dropped_iterations: dropped ? dropped.count ?? 0 : 0,
    vus_max: vus.value ?? vus.max ?? null,
    umbrales: lista,
    umbrales_ok: lista.every((u) => u.ok),
    endpoints: porEndpoint(data),
    checks_fallidos: checks(data.root_group).filter((c) => c.fallos > 0),
  };
}
