import { parsearTextoACentavos } from './dinero';
import type { Moneda } from '../types/modelo';

export const ELTOQUE_ENDPOINT = 'https://tasas.eltoque.com/v1/trmi';
const STORAGE_ELTOQUE_KEY = 'bodega_eltoque_local_v1';
const COOLDOWN_MS = 30_000;
const TIMEOUT_MS = 20_000;

export interface MapeoEltoque {
  USD: string | null;
  EUR: string | null;
  MLC: string | null;
}

export interface ConfigEltoqueLocal {
  token: string;
  parametros: string;
  mapeo: MapeoEltoque;
  ultimaConsultaMs: number;
}

export interface CandidatoNumeroEltoque {
  ruta: string;
  valorTexto: string;
  centavos: number;
}

export type ResultadoConsultaEltoque =
  | {
      ok: true;
      candidatos: CandidatoNumeroEltoque[];
      rawJson: unknown;
      consultadoEnIso: string;
    }
  | {
      ok: false;
      esCors: boolean;
      mensaje: string;
    };

export function leerConfigEltoqueLocal(): ConfigEltoqueLocal {
  const defecto: ConfigEltoqueLocal = {
    token: '',
    parametros: '',
    mapeo: { USD: null, EUR: null, MLC: null },
    ultimaConsultaMs: 0,
  };
  try {
    const raw = localStorage.getItem(STORAGE_ELTOQUE_KEY);
    if (!raw) return defecto;
    const parsed = JSON.parse(raw) as Partial<ConfigEltoqueLocal>;
    return {
      token: typeof parsed.token === 'string' ? parsed.token : '',
      parametros: typeof parsed.parametros === 'string' ? parsed.parametros : '',
      mapeo: {
        USD: typeof parsed.mapeo?.USD === 'string' ? parsed.mapeo.USD : null,
        EUR: typeof parsed.mapeo?.EUR === 'string' ? parsed.mapeo.EUR : null,
        MLC: typeof parsed.mapeo?.MLC === 'string' ? parsed.mapeo.MLC : null,
      },
      ultimaConsultaMs:
        typeof parsed.ultimaConsultaMs === 'number' && parsed.ultimaConsultaMs >= 0
          ? parsed.ultimaConsultaMs
          : 0,
    };
  } catch {
    return defecto;
  }
}

export function guardarConfigEltoqueLocal(config: ConfigEltoqueLocal): void {
  try {
    localStorage.setItem(STORAGE_ELTOQUE_KEY, JSON.stringify(config));
  } catch {
    // Ignorar si almacenamiento restringido
  }
}

export function segundosEsperaEltoque(ultimaConsultaMs: number, ahoraMs = Date.now()): number {
  const restanteMs = ultimaConsultaMs + COOLDOWN_MS - ahoraMs;
  if (restanteMs <= 0) return 0;
  return Math.trunc((restanteMs + 999) / 1000);
}

/**
 * Extrae todos los valores numéricos válidos (> 0) de cualquier estructura JSON sin asumir formato.
 */
export function extraerCandidatosNumericos(
  nodo: unknown,
  prefijo = ''
): CandidatoNumeroEltoque[] {
  const resultado: CandidatoNumeroEltoque[] = [];

  const visitar = (valor: unknown, ruta: string) => {
    if (valor === null || valor === undefined) return;
    if (typeof valor === 'number') {
      if (!Number.isFinite(valor) || valor <= 0) return;
      const texto = String(valor);
      const centavos = parsearTextoACentavos(texto);
      if (centavos > 0) {
        resultado.push({ ruta: ruta || 'valor', valorTexto: texto, centavos });
      }
      return;
    }
    if (typeof valor === 'string') {
      const limpio = valor.trim();
      if (!/^\d+([.,]\d{1,4})?$/.test(limpio)) return;
      const centavos = parsearTextoACentavos(limpio);
      if (centavos > 0) {
        resultado.push({ ruta: ruta || 'valor', valorTexto: limpio, centavos });
      }
      return;
    }
    if (Array.isArray(valor)) {
      valor.forEach((item, idx) => visitar(item, `${ruta}[${idx}]`));
      return;
    }
    if (typeof valor === 'object') {
      for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
        visitar(v, ruta ? `${ruta}.${k}` : k);
      }
    }
  };

  visitar(nodo, prefijo);
  return resultado;
}

export function validarTasaNumericaPositivaCentavos(
  centavos: number | undefined | null,
  moneda: Moneda
): number {
  if (centavos === undefined || centavos === null || !Number.isFinite(centavos)) {
    throw new Error(`El valor para ${moneda} no es numérico.`);
  }
  const entero = Math.trunc(centavos);
  if (entero <= 0) {
    throw new Error(`La tasa para ${moneda} no puede estar vacía ni ser cero.`);
  }
  return entero;
}

export async function consultarTasasEltoque(params: {
  token: string;
  parametros: string;
}): Promise<ResultadoConsultaEltoque> {
  if (!ELTOQUE_ENDPOINT.startsWith('https://')) {
    return {
      ok: false,
      esCors: false,
      mensaje: 'La dirección de consulta debe empezar por https://.',
    };
  }

  const tokenLimpio = params.token.trim();
  if (!tokenLimpio) {
    return {
      ok: false,
      esCors: false,
      mensaje: 'Escribe tu token de elTOQUE antes de consultar.',
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      esCors: false,
      mensaje: 'Sin conexión a internet. Se mantiene la última tasa guardada.',
    };
  }

  const queryLimpia = params.parametros.trim().replace(/^\?+/, '');
  const url = queryLimpia ? `${ELTOQUE_ENDPOINT}?${queryLimpia}` : ELTOQUE_ENDPOINT;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tokenLimpio}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        esCors: false,
        mensaje: `Token rechazado por elTOQUE (HTTP ${resp.status}). Revisa tu token.`,
      };
    }

    if (resp.status === 429) {
      return {
        ok: false,
        esCors: false,
        mensaje: 'Límite de consultas superado en elTOQUE (HTTP 429). Intenta más tarde.',
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        esCors: false,
        mensaje: `Error del servidor elTOQUE (HTTP ${resp.status}).`,
      };
    }

    const texto = await resp.text();
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(texto);
    } catch {
      return {
        ok: false,
        esCors: false,
        mensaje: 'La respuesta de elTOQUE no es un JSON válido.',
      };
    }

    const candidatos = extraerCandidatosNumericos(rawJson);
    if (candidatos.length === 0) {
      return {
        ok: false,
        esCors: false,
        mensaje: 'La respuesta JSON de elTOQUE no contiene valores numéricos mayores que cero.',
      };
    }

    return {
      ok: true,
      candidatos,
      rawJson,
      consultadoEnIso: new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        esCors: false,
        mensaje: 'Tiempo de espera agotado (20 segundos). Se mantiene la última tasa guardada.',
      };
    }
    const onlineAhora = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (err instanceof TypeError && onlineAhora) {
      return {
        ok: false,
        esCors: true,
        mensaje:
          'Bloqueo CORS: el servidor tasas.eltoque.com no permite llamadas directas desde este navegador. Actualiza las tasas manualmente abajo; se mantiene la última tasa guardada.',
      };
    }
    return {
      ok: false,
      esCors: false,
      mensaje:
        err instanceof Error
          ? `Fallo al consultar elTOQUE: ${err.message}`
          : 'No se pudo conectar con elTOQUE.',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}
