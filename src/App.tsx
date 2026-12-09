/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  AlertTriangle,
  Boxes,
  ClipboardList,
  Lock,
  Moon,
  ReceiptText,
  Settings,
  ShoppingCart,
  Sun,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AjustesRespaldoView } from './components/AjustesRespaldoView';
import { CajaView } from './components/CajaView';
import { HistorialVentasView } from './components/HistorialVentasView';
import { InventarioView } from './components/InventarioView';
import { PinLockScreen } from './components/PinLockScreen';
import { PreciosVendedorView } from './components/PreciosVendedorView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { VentaRapidaView } from './components/VentaRapidaView';
import { cargarEstadoCompleto, type SnapshotEstadoApp } from './db/indexedDb';
import { useOnlineStatus } from './hooks/usePWA';
import { calcularLotesPorProducto, calcularStockPorProducto } from './lib/calculos';
import { obtenerFechaHoraLocal } from './lib/dinero';
import type { UsuarioSesion } from './types/modelo';

type PestanaDueno = 'VENDER' | 'VENTAS' | 'STOCK' | 'CAJA' | 'AJUSTES';
type PestanaVendedor = 'VENDER' | 'PRECIOS';

export default function App() {
  const [estado, setEstado] = useState<SnapshotEstadoApp | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [usuario, setUsuario] = useState<UsuarioSesion | null>(null);
  const [tabDueno, setTabDueno] = useState<PestanaDueno>('VENDER');
  const [tabVendedor, setTabVendedor] = useState<PestanaVendedor>('VENDER');
  const [temaOscuro, setTemaOscuro] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bodega_tema_oscuro') === '1';
    } catch {
      return false;
    }
  });

  const isOnline = useOnlineStatus();

  useEffect(() => {
    const root = document.documentElement;
    if (temaOscuro) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('bodega_tema_oscuro', temaOscuro ? '1' : '0');
    } catch {
      // Ignorar si almacenamiento restringido
    }
  }, [temaOscuro]);

  const refrescarEstado = useCallback(async () => {
    try {
      const snap = await cargarEstadoCompleto();
      setEstado(snap);
      setErrorCarga(null);
    } catch (err) {
      setErrorCarga(err instanceof Error ? err.message : 'Error al abrir la base de datos local.');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void refrescarEstado();
  }, [refrescarEstado]);

  const alertaRespaldo24h = useMemo(() => {
    if (!estado) return false;
    const ultimo = estado.configuracion.ultimo_respaldo_en;
    if (!ultimo) {
      return estado.ventas.length > 0;
    }
    const ms = Date.now() - Date.parse(ultimo);
    return Number.isFinite(ms) && ms > 24 * 60 * 60 * 1000;
  }, [estado]);

  const totalAlertasStock = useMemo(() => {
    if (!estado) return 0;
    const { fecha: hoy } = obtenerFechaHoraLocal();
    const stockMapa = calcularStockPorProducto(estado.movimientosInventario);
    const lotesMapa = calcularLotesPorProducto(
      estado.movimientosInventario,
      estado.configuracion.dias_alerta_vencimiento,
      hoy
    );
    let count = 0;
    for (const p of estado.productos) {
      if (!p.activo) continue;
      const stock = stockMapa.get(p.id) ?? 0;
      if (stock <= p.stock_minimo_milesimas) count++;
      const lotes = lotesMapa.get(p.id) ?? [];
      for (const l of lotes) {
        if (l.estado_vencimiento === 'VENCIDO' || l.estado_vencimiento === 'POR_VENCER') {
          count++;
        }
      }
    }
    return count;
  }, [estado]);

  if (cargando) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#F4F6F8] dark:bg-slate-950 p-6">
        <p className="text-base font-semibold text-slate-700 dark:text-slate-300">
          Cargando caja local...
        </p>
      </div>
    );
  }

  if (errorCarga || !estado) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#F4F6F8] dark:bg-slate-950 p-6 text-center space-y-3">
        <p className="text-base font-bold text-red-600 dark:text-red-400">
          {errorCarga ?? 'No se pudo iniciar la base local.'}
        </p>
        <button
          type="button"
          onClick={() => void refrescarEstado()}
          className="min-h-[48px] px-5 rounded-xl bg-slate-900 text-white text-sm font-bold"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!usuario) {
    return (
      <PinLockScreen
        nombreMercado={estado.configuracion.nombre_mercado}
        temaOscuro={temaOscuro}
        onToggleTema={() => setTemaOscuro((v) => !v)}
        onAuthenticated={(sesion) => {
          setUsuario(sesion);
          setTabDueno('VENDER');
          setTabVendedor('VENDER');
        }}
      />
    );
  }

  const esDueno = usuario.rol === 'DUENO';

  return (
    <div className="h-dvh flex flex-col bg-[#F4F6F8] dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Barra superior compacta */}
      <header className="shrink-0 h-13 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <span className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate">
            {estado.configuracion.nombre_mercado}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            · {esDueno ? 'Dueño' : 'Vendedor'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isOnline && (
            <span
              className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 dark:text-amber-400 px-2"
              title="Sin internet. Todo se guarda en el teléfono."
            >
              <WifiOff className="h-4 w-4" />
              <span className="hidden sm:inline">Sin conexión</span>
            </span>
          )}
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setTemaOscuro((v) => !v)}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Cambiar tema claro u oscuro"
          >
            {temaOscuro ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setUsuario(null)}
            className="min-h-[40px] px-2.5 inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
            aria-label="Bloquear caja y cambiar usuario"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>PIN</span>
          </button>
        </div>
      </header>

      {/* Aviso si hace > 24 h sin respaldo completo */}
      {esDueno && alertaRespaldo24h && tabDueno !== 'AJUSTES' && (
        <div className="shrink-0 bg-amber-100 dark:bg-amber-950/70 border-b border-amber-200 dark:border-amber-900 px-3 py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <span className="truncate">Hace más de 24 h sin respaldo en archivo</span>
          </div>
          <button
            type="button"
            onClick={() => setTabDueno('AJUSTES')}
            className="shrink-0 rounded-lg bg-amber-800 dark:bg-amber-600 px-2.5 py-1 text-xs font-bold text-white"
          >
            Respaldar
          </button>
        </div>
      )}

      {/* Contenido principal */}
      <main className="flex-1 min-h-0 mx-auto w-full max-w-7xl overflow-hidden">
        {esDueno ? (
          <>
            {tabDueno === 'VENDER' && (
              <VentaRapidaView
                configuracion={estado.configuracion}
                productos={estado.productos}
                movimientosInventario={estado.movimientosInventario}
                usuario={usuario}
                onVentaRegistrada={async () => {
                  await refrescarEstado();
                }}
              />
            )}
            {tabDueno === 'VENTAS' && (
              <HistorialVentasView
                ventas={estado.ventas}
                ventaItems={estado.ventaItems}
                movimientosCaja={estado.movimientosCaja}
                usuario={usuario}
                onRefrescar={refrescarEstado}
              />
            )}
            {tabDueno === 'STOCK' && (
              <InventarioView
                configuracion={estado.configuracion}
                productos={estado.productos}
                movimientos={estado.movimientosInventario}
                conteos={estado.conteosFisicos}
                usuario={usuario}
                onRefrescar={refrescarEstado}
              />
            )}
            {tabDueno === 'CAJA' && (
              <CajaView
                ventas={estado.ventas}
                movimientosCaja={estado.movimientosCaja}
                cierresCaja={estado.cierresCaja}
                usuario={usuario}
                onRefrescar={refrescarEstado}
              />
            )}
            {tabDueno === 'AJUSTES' && (
              <AjustesRespaldoView
                configuracion={estado.configuracion}
                historialTasas={estado.historialTasas}
                usuarios={estado.usuarios}
                ventas={estado.ventas}
                movimientosCaja={estado.movimientosCaja}
                productos={estado.productos}
                ventaItems={estado.ventaItems}
                usuario={usuario}
                alertaRespaldo24h={alertaRespaldo24h}
                onRefrescar={refrescarEstado}
              />
            )}
          </>
        ) : (
          <>
            {tabVendedor === 'VENDER' && (
              <VentaRapidaView
                configuracion={estado.configuracion}
                productos={estado.productos}
                movimientosInventario={estado.movimientosInventario}
                usuario={usuario}
                onVentaRegistrada={async () => {
                  await refrescarEstado();
                }}
              />
            )}
            {tabVendedor === 'PRECIOS' && (
              <PreciosVendedorView
                configuracion={estado.configuracion}
                productos={estado.productos}
                movimientosInventario={estado.movimientosInventario}
              />
            )}
          </>
        )}
      </main>

      {/* Navegación inferior ergonómica para pulgar */}
      <nav
        aria-label="Navegación principal"
        className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pb-safe"
      >
        {esDueno ? (
          <div className="mx-auto max-w-2xl grid grid-cols-5 h-15">
            {(
              [
                { id: 'VENDER', label: 'Vender', Icon: ShoppingCart },
                { id: 'VENTAS', label: 'Ventas', Icon: ReceiptText },
                {
                  id: 'STOCK',
                  label: totalAlertasStock > 0 ? `Stock (${totalAlertasStock})` : 'Stock',
                  Icon: Boxes,
                },
                { id: 'CAJA', label: 'Caja', Icon: Wallet },
                { id: 'AJUSTES', label: 'Ajustes', Icon: Settings },
              ] as const
            ).map(({ id, label, Icon }) => {
              const activa = tabDueno === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTabDueno(id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[10px] sm:text-[11px] font-bold transition ${
                    activa
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : id === 'STOCK' && totalAlertasStock > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={activa ? 2.4 : 2} />
                  <span className="truncate max-w-full px-0.5">{label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mx-auto max-w-md grid grid-cols-2 h-15">
            {(
              [
                { id: 'VENDER', label: 'Venta Rápida', Icon: ShoppingCart },
                { id: 'PRECIOS', label: 'Ver Precios', Icon: ClipboardList },
              ] as const
            ).map(({ id, label, Icon }) => {
              const activa = tabVendedor === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTabVendedor(id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-xs font-bold transition ${
                    activa
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={activa ? 2.4 : 2} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        )}
      </nav>
    </div>
  );
}
