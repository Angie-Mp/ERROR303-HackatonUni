# RutaCuota — Inteligencia de cobranza con historial y telemetría

Prototipo para el track IA & Fintech de HACK[CIS] UNI 2026. Incluye dashboard, exportación de plantillas, consulta de Millennium Tracker, mapa Leaflet/OpenStreetMap, copiloto local y laboratorio de evaluación predictiva.

## Ejecutar

Requisitos: Node.js 18 o superior.

1. Descomprime el ZIP y abre la carpeta `RutaCuota_Integrado` en VS Code.
2. Copia `.env.example` a `.env`.
   - macOS/Linux: `cp .env.example .env`
   - Windows PowerShell: `Copy-Item .env.example .env`
3. Agrega una API key vigente a `MT_API_KEY` en `.env` (no la compartas ni la subas a Git).
4. Ejecuta `npm start`.
5. Abre `http://localhost:3000`.

No requiere `npm install`: el servidor usa módulos nativos de Node.js. La cartografía y las fuentes de Google Fonts/Leaflet requieren conexión a internet.

## Módulos

- **Resumen ejecutivo:** KPIs y distribución de riesgo.
- **Riesgo por cliente / cuota:** explicación de señales, filtros, fichas y exportaciones CSV conservando las columnas de las plantillas.
- **Telemetría GPS:** consulta individual por unidad, mapa interactivo sobre OpenStreetMap, métricas de posiciones, días con señal, distancia reportada y eventos.
- **Modelos & evaluación:** baseline explicable de pagos, regresión logística supervisada, validación temporal, Recall@20% y exportación de resultados.
- **Copiloto:** asistente conversacional local que responde usando las métricas cargadas; no es un LLM externo.

## Modelo y evaluación

El archivo `js/analytics.js` implementa una regresión logística binaria con estandarización de variables y regularización L2. La etiqueta es una cuota completada con `dias_atraso >= 7`. Se excluyen cuotas refinanciadas y cuotas en curso/no completadas porque no tienen un resultado observable equivalente.

Las variables del modelo se calculan solo con cuotas anteriores a la cuota objetivo:

- número de cuotas previas;
- tasa histórica de atrasos de 7 o más días;
- tasa histórica de atrasos de 3 o más días;
- demora media;
- proporción de atrasos recientes;
- cuotas parciales/en curso previas;
- proporción de pagos adelantados.

**Corte de validación:** entrenamiento con cuotas observadas hasta el 15/10/2026; prueba con cuotas observadas del 16/10/2026 al 31/10/2026. El modelo se entrena a nivel cuota. Para Recall@20%, los resultados del periodo de prueba se agregan a nivel contrato: un contrato es positivo si al menos una cuota completada en la ventana tuvo 7+ días de atraso; el score del contrato es el máximo score de sus cuotas evaluadas. El top 20% se calcula sobre contratos de prueba.

El panel muestra métricas obtenidas al ejecutar el código sobre los JSON incluidos. Son resultados retrospectivos de este conjunto, no una garantía de rendimiento futuro, no una probabilidad calibrada y no una evaluación independiente del sponsor. Revisar la distribución temporal y la cobertura de resultados antes de usar en producción.

## GPS: qué hace y qué falta para entrenar un modelo combinado

El servidor consulta `GET https://millenniumtracker.com/api/integrations/v1/code/{code}` usando el header `X-API-Key`, con `from` y `to` ISO-8601. La key permanece en el servidor, en `.env`. El front-end no contiene secretos.

El GPS consultado se resume en número de posiciones, días con señal, distancia reportada por el proveedor y eventos. Las posiciones se dibujan en un mapa cartográfico. Una ausencia de posiciones es **dato faltante**, no cero actividad. La línea une muestras GPS y no representa navegación giro a giro.

**No se afirma que el modelo actual use GPS.** La consulta de GPS disponible es individual y de una semana adicional; no hay en el paquete una tabla histórica GPS emparejada por contrato y fecha que permita construir features previas a cada corte, entrenar un modelo pagos+GPS y medir su uplift frente al baseline sin fuga temporal. Por esa razón, el panel identifica explícitamente el modelo GPS como pendiente de validación y no inventa una mejora.

Para completar la comparación pagos vs. pagos+GPS hacen falta: (1) exportación autorizada de telemetría para el universo de contratos y múltiples ventanas históricas, (2) vínculo unidad-contrato y timestamps confiables, (3) agregados GPS anteriores a cada fecha de predicción, (4) etiquetas de atraso posteriores a esa fecha, y (5) backtest temporal comparable entre ambos modelos.

## Seguridad y privacidad

- No pongas la API key en HTML, JavaScript ni archivos versionados.
- `.env` está excluido por `.gitignore`.
- No subas datos del sponsor a repositorios públicos ni a servicios externos sin autorización expresa. El requisito open source del reto no implica automáticamente que los archivos de datos puedan redistribuirse.
- No se infieren domicilios, rutinas ni actividad cero por ausencia de señal.
- Las alertas son apoyo a revisión humana, no decisiones automáticas de crédito o cobranza.

## Archivos

- `data/historial.json`: historial anonimizado de cuotas/pagos.
- `data/plantilla_clientes.json`: plantilla de predicción por cliente.
- `data/plantilla_cuotas.json`: plantilla de predicción por cuota.
- `js/analytics.js`: entrenamiento, scoring y backtest temporal.
- `js/app.js`: interfaz, GPS, exportaciones y copiloto.
- `server.js`: servidor local y proxy seguro a Millennium Tracker.

## Limitaciones importantes

- La regresión logística se entrena con las etiquetas observables de los datos incluidos. No es un modelo productivo ni está calibrado.
- El periodo de test es histórico y pequeño; los resultados pueden cambiar al ampliar la muestra o modificar la definición de etiqueta.
- El modelo de pagos+GPS no se entrena ni evalúa hasta contar con telemetría histórica emparejada.
- El chat es un asistente local basado en reglas/estadísticas, no un agente generativo conectado a un LLM.
- El mapa necesita coordenadas válidas devueltas por la API y conexión a internet para cargar los tiles.

### Resultado reproducible con los JSON incluidos

Al ejecutar el backtest temporal sobre los datos de este ZIP se obtienen 3,161 cuotas de entrenamiento y 450 contratos en el conjunto de prueba; 72 contratos presentan al menos una cuota completada con atraso de 7+ días. En el top 20% (90 contratos): baseline de pagos captura 59/72 positivos (Recall@20% 81.9%, precisión@20% 65.6%); regresión logística captura 60/72 (Recall@20% 83.3%, precisión@20% 66.7%). Es una diferencia pequeña en una sola ventana histórica, no demuestra por sí sola una mejora estable ni reemplaza validación adicional. El GPS no está incluido en esas métricas.

El archivo CSV adicional `rutacuota_scores_modelo_clientes.csv` exporta el score de ranking del modelo logístico por cliente y el baseline. El score logístico se marca como **no calibrado** y no sustituye automáticamente la plantilla oficial de probabilidad; la plantilla oficial mantiene la salida heurística existente hasta que el equipo valide y calibre el modelo para el uso previsto.
