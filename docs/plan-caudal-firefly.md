# Caudal × Firefly III — Roadmap Maestro por Fases (`v1.3` → `v1.7`)

Este plan alinea **Caudal** con las capacidades actuales de **Firefly III (`v6.7.x`)** y su API REST, manteniendo siempre:
- **Cero telemetría** y conexión directa a tu instancia self-hosted de Firefly III.
- **Aislamiento estricto** entre tu patrimonio personal y el [Fondo Común](household-setup.md).
- **Ejecución por fases con subagentes en paralelo**, donde cada fase entrega un hito verificable (`lint`, `tsc`, tests unitarios e IPA listo para iPhone).

---

## Diagnóstico: Firefly III `v6.7.16` vs. Caudal `v1.2.0`

| Capacidad de Firefly III (`v6.4`–`v6.7`) | Estado en Caudal `v1.2.0` | Oportunidad en Caudal |
|---|---|---|
| **Subscriptions (`/api/v1/subscriptions`)** (renombre oficial de *Bills* en v6.7) | Solo lectura parcial vía `/api/v1/bills` | Compatibilidad dual (`subscriptions` con fallback a `bills`) + CRUD completo y control esperado vs. pagado |
| **Recurring Transactions (`/api/v1/recurrences`)** + disparo vía API (v6.4+) | Sin soporte | Calendario de próximos cobros/ingresos, crear/pausar recurrencias y disparo manual en 1 toque |
| **Budget Limits & Auto-Budgets (`/api/v1/budgets`, `/budget-limits`)** | Solo lectura | Editar límites mensuales desde el iPhone, alertas por ritmo de gasto y vista de presupuesto disponible |
| **Piggy Banks (`/api/v1/piggy-banks`)** (multi-cuenta en v6.2+) | Solo lectura | Crear/editar metas de ahorro y abonar/retirar en 1 toque |
| **Liabilities & Credit Card metadata** (`monthly_payment_date`, `interest`, `liabilities`) | Hub básico de tarjetas (`ccAsset`) | Fechas de corte/pago, cuotas, deudas/préstamos (`liabilities`) y simulador de abono |
| **Insights (`/api/v1/insight/*`) & Exchange Rates (v6.2+)** | Uso limitado en Resumen Mensual | Motor de inteligencia financiera: anomalías, proyección de cierre de mes, runway real y flujo proyectado |
| **Webhooks (`/api/v1/webhooks`) & Data Importer / Bank Sync** | Diagnóstico básico de sync local | Bandeja de conciliación en la app (duplicados, pendientes de revisar, reglas sugeridas) |

---

## Orden de Fases y Carriles de Subagentes

```mermaid
flowchart LR
  F1["Fase 1 (v1.3)\nAutomatización, Conciliación\ny Subscriptions/Recurrences"]
  F2["Fase 2 (v1.4)\nInteligencia Financiera,\nPresupuestos y Metas"]
  F3["Fase 3 (v1.5)\nTarjetas, Cuotas\ny Deudas (Liabilities)"]
  F4["Fase 4 (v1.6)\nFondo Común 2.0\n(Pareja)"]
  F5["Fase 5 (v1.7)\nExperiencia Visual\n(Dashboard Modular & Charts)"]

  F1 --> F2 --> F3 --> F4 --> F5
```

---

### Fase 1 (`v1.3.0`) — Automatización, Conciliación y Subscriptions / Recurrences
**Objetivo:** Que los datos entren limpios, sin duplicados y con visibilidad total de compromisos recurrentes de Firefly III `v6.7`.

- **Subagente A — Subscriptions, Recurrences y Detección de Versión (`src/models/`, `src/lib/`):**
  - Verificación de versión del servidor vía `GET /api/v1/about` para habilitar capacidades de Firefly III `>= 6.7.0` (como `/api/v1/subscriptions`, fechas de pago de tarjetas corregidas en 6.7.0 y vista previa de reglas) y mostrar aviso claro si el servidor está en una versión anterior.
  - Adaptador dual `/api/v1/subscriptions` con fallback automático a `/api/v1/bills` (compatible con Firefly III `v6.2`–`v6.7+`).
  - Nuevo modelo `recurrences` (`GET/POST/PUT/DELETE /api/v1/recurrences` + trigger manual).
  - Nueva vista de **Pagos Recurrentes y Suscripciones** con línea de tiempo de próximos 30 días (esperado vs. pagado).
- **Subagente B — Bandeja de Conciliación y Duplicados (`src/lib/reconciliation.ts`, UI en `TransactionsScreen` / `AutomationRulesScreen`):**
  - Detector en-app de posibles duplicados (mismo monto ± tolerancia, misma fecha ±2 días, comercio similar entre Gmail/Apple Wallet/manual) con **vista de comparación lado a lado** y acción de **Fusionar / Descartar**.
  - **Confirmación explícita antes de conciliar (`reconciled: true`):** dado que Firefly III bloquea la edición del importe una vez conciliado el movimiento, la UI siempre muestra el resumen comparativo y pide confirmación antes de cerrar cada transacción, además de un filtro «Pendientes de revisar».
- **Verificación:** Tests unitarios del detector de versión (`/api/v1/about`), adaptador dual (`subscriptions`/`bills`), flujo de comparación + confirmación de conciliación, detector de duplicados y `recurrences`, `npm run lint`, `npx tsc --noEmit`.

---

### Fase 2 (`v1.4.0`) — Inteligencia Financiera, Presupuestos Editables y Metas (Piggy Banks)
**Objetivo:** Pasar de «ver el pasado» a **anticipar el mes** y gestionar presupuestos/metas desde el iPhone.

- **Subagente A — Motor de Inteligencia Financiera (`src/lib/financial-intelligence.ts`):**
  - Proyección de cierre de mes combinando gasto actual + `subscriptions` + `recurrences` pendientes.
  - Detector de **gastos inusuales** (compara cada categoría del mes contra el promedio móvil de 3 meses de Firefly III `/api/v1/insight/expense/category`).
  - Cálculo de **tasa de ahorro real** y **pista (runway)** excluyendo cuentas del Fondo Común y tarjetas de crédito.
- **Subagente B — Presupuestos y Metas Interactivas (`Budgets` + `PiggyBanks`):**
  - Crear y ajustar límites mensuales de presupuesto (`POST/PUT /api/v1/budgets/{id}/limits`) directamente desde el iPhone.
  - Acciones rápidas en **Metas de Ahorro (Piggy Banks)**: abonar, retirar y crear/editar metas sin abrir el navegador web de Firefly III.
- **Verificación:** Tests unitarios de proyecciones, anomalías y mutaciones de presupuestos/metas con cobertura multi-moneda estricta.

---

### Fase 3 (`v1.5.0`) — Tarjetas de Crédito, Cuotas y Deudas (`Liabilities`)
**Objetivo:** Control completo de tarjetas, fechas de corte/pago y créditos/préstamos.

- **Subagente A — Tarjetas Pro (`src/lib/credit-cards.ts`, `CreditCardsHub.tsx`):**
  - Lectura de metadatos de Firefly III (`monthly_payment_date`, `credit_card_type`, `notes`) para mostrar **días restantes al corte/pago**, porcentaje de utilización con alertas y recordatorios locales automáticos antes del vencimiento.
  - Seguimiento de compras a **cuotas** (usando metadatos/etiquetas o recurrencias vinculadas a la tarjeta) mostrando cuota actual (`3/12`) y saldo comprometido de los próximos meses.
- **Subagente B — Hub de Deudas y Préstamos (`accounts?type=liabilities`):**
  - Nueva sección para préstamos, hipotecas y deudas (`debt`, `loan`, `mortgage`) con tasa de interés (`interest` / `interest_period`), progreso amortizado y botón de **Registrar abono**.
- **Verificación:** Tests unitarios de cálculo de corte/utilización/cuotas y verificación de no doble conteo en `Net Worth`.

---

### Fase 4 (`v1.6.0`) — Fondo Común 2.0 (Finanzas en Pareja)
**Objetivo:** Llevar el módulo de pareja al nivel de una app compartida completa sin contaminar jamás el patrimonio individual.

- **Subagente A — Presupuestos y Metas del Hogar (`src/lib/household-client.ts`, `src/models/household.ts`):**
  - Presupuestos mensuales compartidos por categoría en el libro del Fondo Común (ej. Mercado, Servicios, Salidas).
  - Metas de ahorro conjuntas (viajes, fondo de emergencia del hogar) apoyadas en `Piggy Banks` del ledger compartido.
- **Subagente B — Liquidación Automática y Resumen de Pareja:**
  - Liquidación en 1 toque que sugiere la transferencia exacta según la regla configurada (`50/50` o proporcional al ingreso) y genera el comprobante compartible por Share Sheet.
  - Garantía de aislamiento total (`assertHouseholdIsolation` en tests) para que nada afecte el `Net Worth` personal.
- **Verificación:** Suite ampliada de tests de aislamiento de perfil y cálculos de liquidación proporcional.

---

### Fase 5 (`v1.7.0`) — Experiencia Visual Premium (Estilo Whisper Money + iOS Nativo)
**Objetivo:** Elevar la claridad visual, personalización y fluidez táctil en iPhone a 120 FPS.

- **Subagente A — Dashboard Modular Personalizable:**
  - Permitir activar, ocultar y reordenar tarjetas del *Inicio* (Patrimonio Neto, Flujo de Caja, Tarjetas, Próximos Pagos, Alertas Inteligentes, Metas) con presets listos (*Minimalista*, *Completo*, *Enfoque Ahorro*).
- **Subagente B — Gráficas Interactivas y Pulido Visual:**
  - Scrubbing táctil con háptica en la gráfica de Patrimonio Neto y Flujo de Caja (arrastrar el dedo para ver valor exacto por día/mes).
  - Refinamiento de tipografía tabular, contraste en Modo Claro y Modo Oscuro (Obsidian + Emerald), y soporte completo de `Ocultar comercios en modo privado` en todas las vistas nuevas.
- **Verificación:** Revisión visual en iPhone real (Modo Claro + Oscuro + Modo Privado) + suite completa de CI (`lint`, `tsc`, unit, quick-access, AltSource, iOS tests).

---

## Reglas de Trabajo para Todas las Fases

1. **Repo público (`Cristiant2608/caudal`) primero y 100% limpio:** Cero PII, cero nombres bancarios personales, cero tokens; los scripts personales de sincronización bancaria siguen únicamente en el repo privado.
2. **Release incremental por fase:** Al cerrar cada fase, validamos todo en local, publicamos tag `v1.x.0` (lo que actualiza automáticamente GitHub Releases + `docs/apps.json` para SideStore/AltStore) e instalamos en tu iPhone por USB para probar en dispositivo real.
3. **Compatibilidad garantizada con Firefly III `v6.7.16`:** Toda llamada nueva usa endpoints estables de `/api/v1/` con fallbacks seguros para instancias `v6.2`+.
