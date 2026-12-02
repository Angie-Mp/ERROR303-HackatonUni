const $=id=>document.getElementById(id);
let historyRows=[],clientTemplate=[],quotaTemplate=[],clientResults=[],quotaResults=[];
let evaluationResults=null;
const gpsFeatureByUnit=new Map();
const CUT="2026-11-01";
const viewNames={resumen:"Resumen ejecutivo",clientes:"Riesgo por cliente",cuotas:"Riesgo por cuota",gps:"Telemetría GPS",copiloto:"Copiloto inteligente"};
function showView(name){
 if(!viewNames[name])return;
 document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id===`view-${name}`));
 document.querySelectorAll(".nav[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
 const crumb=$("crumbCurrent");if(crumb)crumb.textContent=viewNames[name];
 history.replaceState(null,"",`#${name}`);
 window.scrollTo({top:0,behavior:"smooth"});
}
document.querySelectorAll(".nav[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));

function sigmoid(x){return 1/(1+Math.exp(-x))}
function featuresFor(client){
 const rows=historyRows.filter(r=>r.cliente===client && r.fecha_esperada<=CUT);
 const paid=rows.filter(r=>r.fecha_completada && r.dias_atraso!==null && !r.comentario.includes("en curso"));
 const late7=paid.filter(r=>r.dias_atraso>=7),late3=paid.filter(r=>r.dias_atraso>=3);
 const partial=rows.filter(r=>r.n_pagos>0&&!r.fecha_completada&&r.comentario.includes("en curso")).length;
 const refinanced=rows.filter(r=>r.comentario==="Refinanciada").length;
 const early=paid.filter(r=>r.dias_atraso<0).length;
 const avg=paid.length?paid.reduce((s,r)=>s+r.dias_atraso,0)/paid.length:0;
 const recent=paid.slice().sort((a,b)=>b.fecha_esperada.localeCompare(a.fecha_esperada)).slice(0,4);
 const recentLate=recent.filter(r=>r.dias_atraso>=3).length;
 const lateRate=paid.length?late7.length/paid.length:0;
 // Heurística transparente. No se presenta como probabilidad calibrada ni ML entrenado.
 let logit=-2.15 + Math.min(late7.length,6)*.34 + Math.min(late3.length,8)*.12 + Math.max(0,avg)*.075 + recentLate*.32 + partial*.22 - Math.min(early,5)*.09 - refinanced*.12;
 if(!paid.length)logit+=.25;
 const probability=Math.max(.02,Math.min(.98,sigmoid(logit)));
 const reasons=[];
 if(late7.length)reasons.push(`${late7.length} cuotas completadas con ≥7 días de atraso`);
 if(recentLate)reasons.push(`${recentLate} de las últimas ${recent.length} cuotas con demora ≥3 días`);
 if(partial)reasons.push(`${partial} cuota(s) fraccionada(s) en curso`);
 if(avg>0)reasons.push(`demora promedio de ${avg.toFixed(1)} días`);
 if(early)reasons.push(`${early} pagos adelantados como factor favorable`);
 if(refinanced)reasons.push(`${refinanced} cuota(s) refinanciada(s), no tratadas como impago`);
 return {cliente:client,historyCount:rows.length,paidCount:paid.length,late7:late7.length,late3:late3.length,partial,refinanced,early,avg,probability,reasons,unit:rows[0]?.unidad||""};
}
function level(p){return p>=.75?"Crítico":p>=.5?"Alto":p>=.25?"Medio":"Bajo"}
function reason(f){return f.reasons.length?f.reasons.join(" · "):"Historial sin atrasos significativos registrados al corte."}
function buildPredictions(){
 const byClient=new Map();historyRows.forEach(r=>{if(!byClient.has(r.cliente))byClient.set(r.cliente,[]);byClient.get(r.cliente).push(r)});
 clientResults=clientTemplate.map(t=>{const f=featuresFor(t.codigo_cliente);return {...t,...f,probability:f.probability,level:level(f.probability)}});
 quotaResults=quotaTemplate.map(t=>{const f=featuresFor(t.codigo_cliente);const due=new Date(t.fecha_esperada+"T00:00:00"),cut=new Date(CUT+"T00:00:00");const days=Math.max(0,Math.round((due-cut)/86400000));const installmentAdj=days<=3?.045:days>=10?-.025:0;const p=Math.max(.02,Math.min(.98,f.probability+installmentAdj));return {...t,...f,probability:p,level:level(p),recommendation:p>=.5?"Contacto preventivo antes del vencimiento":"Recordatorio cordial y seguimiento habitual"}});
}
function pct(p){return (p*100).toFixed(1)+"%"}
function render(){
 $("kClients").textContent=clientResults.length.toLocaleString("es-PE");$("kInstallments").textContent=quotaResults.length.toLocaleString("es-PE");
 $("kHigh").textContent=clientResults.filter(x=>x.probability>=.5).length.toLocaleString("es-PE");
 $("kGps").textContent=new Set(historyRows.map(r=>r.unidad)).size.toLocaleString("es-PE");
 const c={Bajo:0,Medio:0,Alto:0,Crítico:0};clientResults.forEach(r=>c[r.level]++);
 const total=clientResults.length||1;let a=0,parts=[];const colors={Bajo:"#c9ddce",Medio:"#85b391",Alto:"#e5b477",Crítico:"#c96f65"};
 ["Bajo","Medio","Alto","Crítico"].forEach(k=>{let b=a+c[k]/total*100;parts.push(`${colors[k]} ${a}% ${b}%`);a=b});
 $("donut").style.background=`conic-gradient(${parts.join(",")})`;$("donutN").textContent=clientResults.length;
 $("legend").innerHTML=["Bajo","Medio","Alto","Crítico"].map(k=>`<div><i style="background:${colors[k]}"></i>${k}<b>${c[k]}</b></div>`).join("");
 renderClients();renderQuotas();fillGpsSelect();renderCopilot();
 $("clientTotal").textContent=clientResults.length.toLocaleString("es-PE");
 $("clientCritical").textContent=clientResults.filter(x=>x.level==="Crítico").length.toLocaleString("es-PE");
 $("clientHigh").textContent=clientResults.filter(x=>x.level==="Alto").length.toLocaleString("es-PE");
 $("quotaTotal").textContent=quotaResults.length.toLocaleString("es-PE");
 $("quotaHigh").textContent=quotaResults.filter(x=>x.probability>=.5).length.toLocaleString("es-PE");
}
function visibleClients(){
 const q=$("clientSearch").value.trim().toLowerCase(),filter=$("riskFilter").value;
 return clientResults.filter(r=>(filter==="all"||r.level===filter)&&r.codigo_cliente.toLowerCase().includes(q)).sort((a,b)=>b.probability-a.probability);
}
function visibleQuotas(){
 const q=$("quotaSearch").value.trim().toLowerCase();
 return quotaResults.filter(r=>`${r.codigo_cliente} ${r.n_cuota}`.toLowerCase().includes(q)).sort((a,b)=>b.probability-a.probability);
}
function renderClients(){
 const rows=visibleClients();
 $("clientRows").innerHTML=rows.map(r=>`<tr><td><input class="row-select client-select" type="checkbox" value="${esc(r.codigo_cliente)}" aria-label="Seleccionar ${esc(r.codigo_cliente)}"></td><td class="client">${esc(r.codigo_cliente)}</td><td>${r.historyCount}</td><td>${r.late7}</td><td>${r.avg.toFixed(1)} días</td><td class="prob">${pct(r.probability)}</td><td><span class="pill p-${r.level}">${r.level}</span></td><td class="explain">${esc(reason(r))}</td><td><button class="detail-btn" data-client-detail="${esc(r.codigo_cliente)}">Ver ficha ↗</button></td></tr>`).join("");
 $("clientFoot").textContent=`Mostrando ${rows.length} de ${clientResults.length} clientes · Marca filas para descargar una selección.`;
 $("selectAllClients").checked=false;
}
function renderQuotas(){
 const rows=visibleQuotas();
 $("quotaRows").innerHTML=rows.map((r,i)=>`<tr><td><input class="row-select quota-select" type="checkbox" value="${i}" data-client="${esc(r.codigo_cliente)}" data-due="${esc(r.fecha_esperada)}" data-installment="${esc(r.n_cuota)}" aria-label="Seleccionar cuota de ${esc(r.codigo_cliente)}"></td><td class="client">${esc(r.codigo_cliente)}</td><td>${esc(r.n_cuota)}</td><td>${esc(r.fecha_esperada)}</td><td class="prob">${pct(r.probability)}</td><td><span class="pill p-${r.level}">${r.level}</span></td><td class="explain">${esc(r.recommendation)}</td><td><button class="detail-btn" data-client-detail="${esc(r.codigo_cliente)}">Ver cliente ↗</button></td></tr>`).join("");
 $("quotaFoot").textContent=`Mostrando ${rows.length} de ${quotaResults.length} cuotas · Marca filas para descargar una selección.`;
 $("selectAllQuotas").checked=false;
}
function openClientDetail(code){
 const client=clientResults.find(x=>x.codigo_cliente===code);
 if(!client)return;
 const quotas=quotaResults.filter(x=>x.codigo_cliente===code).sort((a,b)=>a.fecha_esperada.localeCompare(b.fecha_esperada));
 $("detailContent").innerHTML=`<div class="detail-client-head"><div class="detail-car">🚗</div><div><h2>${esc(code)}</h2><p>Resumen de riesgo y próximas cuotas</p></div><span class="pill p-${client.level}">${client.level}</span></div>
 <div class="detail-prob-grid"><div><small>RIESGO DEL CLIENTE</small><strong>${pct(client.probability)}</strong><span>Estimación heurística</span></div><div><small>ATRASOS ≥7 DÍAS</small><strong>${client.late7}</strong><span>En historial registrado</span></div><div><small>DEMORA PROMEDIO</small><strong>${client.avg.toFixed(1)} días</strong><span>Pagos completados</span></div></div>
 <div class="detail-section"><b>¿Por qué tiene este nivel?</b><p>${esc(reason(client))}</p></div>
 <div class="detail-section"><b>Probabilidad por cuota</b>${quotas.length?`<div class="detail-quota-list">${quotas.map(q=>`<div><span><b>Cuota ${esc(q.n_cuota)}</b><small>Vence ${esc(q.fecha_esperada)}</small></span><strong>${pct(q.probability)}</strong><em class="pill p-${q.level}">${q.level}</em></div>`).join("")}</div>`:"<p>No hay cuotas de este cliente en la plantilla de evaluación.</p>"}</div>
 <div class="detail-actions"><button class="primary-btn" id="downloadClientDetail">Descargar ficha CSV ↓</button><button class="secondary-btn" id="downloadClientQuotas">Descargar cuotas ↓</button></div>
 <p class="detail-disclaimer">Las probabilidades son estimaciones experimentales no calibradas. Úsalas para priorizar revisión humana, no como certeza sobre el comportamiento de una persona.</p>`;
 $("detailDialog").showModal();
 $("downloadClientDetail").onclick=()=>downloadCSV(`${code}_resumen_riesgo.csv`,["codigo_cliente","probabilidad_cliente","nivel","cuotas_historial","atrasos_7dias","demora_promedio_dias","explicacion"],[{codigo_cliente:code,probabilidad_cliente:client.probability.toFixed(6),nivel:client.level,cuotas_historial:client.historyCount,atrasos_7dias:client.late7,demora_promedio_dias:client.avg.toFixed(2),explicacion:reason(client)}]);
 $("downloadClientQuotas").onclick=()=>downloadCSV(`${code}_riesgo_cuotas.csv`,["codigo_cliente","n_cuota","fecha_esperada","probabilidad","nivel","accion_sugerida"],quotas.map(q=>({codigo_cliente:q.codigo_cliente,n_cuota:q.n_cuota,fecha_esperada:q.fecha_esperada,probabilidad:q.probability.toFixed(6),nivel:q.level,accion_sugerida:q.recommendation})));
}

function renderCopilot(){
 const critical=clientResults.filter(x=>x.level==="Crítico");
 const high=clientResults.filter(x=>x.level==="Alto");
 const elevated=[...critical,...high].sort((a,b)=>b.probability-a.probability);
 const lateClients=clientResults.filter(x=>x.late7>0).length;
 const partialClients=clientResults.filter(x=>x.partial>0).length;
 const refinanced=historyRows.filter(r=>r.fecha_esperada<=CUT&&r.comentario==="Refinanciada").length;
 const avgRisk=clientResults.length?clientResults.reduce((s,x)=>s+x.probability,0)/clientResults.length:0;
 $("copilotStats").innerHTML=`<div class="copilot-stat"><small>CASOS PARA PRIORIZAR</small><b>${elevated.length.toLocaleString("es-PE")}</b><span>Riesgo alto o crítico</span></div><div class="copilot-stat"><small>CLIENTES CON ATRASOS ≥7 DÍAS</small><b>${lateClients.toLocaleString("es-PE")}</b><span>En su historial de pagos</span></div><div class="copilot-stat"><small>RIESGO MEDIO ESTIMADO</small><b>${pct(avgRisk)}</b><span>Promedio heurístico de cartera</span></div>`;
 const top=elevated.slice(0,3);
 const headline=elevated.length?`Hay ${elevated.length} clientes en niveles alto o crítico. Conviene revisar primero los casos con atrasos recientes y cuotas parciales.`:"No aparecen clientes en nivel alto o crítico según la regla heurística actual. Mantén recordatorios preventivos y seguimiento habitual.";
 const bullets=[];
 if(lateClients)bullets.push(`${lateClients} clientes registran al menos una cuota completada con 7 o más días de atraso.`);
 if(partialClients)bullets.push(`${partialClients} clientes tienen cuotas fraccionadas/en curso; valida acuerdos y próximos pagos.`);
 if(refinanced)bullets.push(`${refinanced} cuotas figuran como refinanciadas y se excluyen de la lectura de impago.`);
 bullets.push("La falta de telemetría GPS no se interpreta como inactividad ni como señal negativa.");
 $("copilotInsight").innerHTML=`<div class="insight-highlight">${esc(headline)}</div><div class="insight-list">${bullets.map(x=>`<div><i>✦</i><span>${esc(x)}</span></div>`).join("")}</div>${top.length?`<div class="top-risk-list"><b>Primeros casos a revisar</b>${top.map(x=>`<div><span>${esc(x.codigo_cliente)}</span><strong>${pct(x.probability)}</strong><em class="pill p-${x.level}">${x.level}</em></div>`).join("")}</div>`:""}`;
}

function fillGpsSelect(){
 $("gpsClient").innerHTML=clientResults.slice().sort((a,b)=>a.cliente.localeCompare(b.cliente)).map(r=>`<option value="${r.cliente}">${r.cliente}</option>`).join("");
 updateGpsCode();
}
function updateGpsCode(){const f=clientResults.find(r=>r.cliente===$("gpsClient").value);$("gpsCode").value=f?.unit||""}
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function downloadCSV(filename,headers,rows){const csv=[headers.join(","),...rows.map(r=>headers.map(h=>`"${String(r[h]??"").replace(/"/g,'""')}"`).join(","))].join("\r\n");const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=filename;a.click();URL.revokeObjectURL(a.href)}
$("exportClients").onclick=()=>exportClientRows(clientResults,"predicciones_contrato.csv");
$("exportQuotas").onclick=()=>exportQuotaRows(quotaResults,"predicciones_cuota.csv");
$("exportClientAlerts").onclick=()=>downloadCSV("alertas_cobranza.csv",
 ["codigo_cliente","probabilidad","nivel_riesgo","motivo","accion_sugerida"],
 clientResults.filter(r=>r.probability>=.35).map(r=>({codigo_cliente:r.codigo_cliente,probabilidad:r.probability.toFixed(6),nivel_riesgo:r.level,motivo:reason(r),accion_sugerida:r.probability>=.5?"Contacto preventivo personalizado antes del vencimiento":"Enviar recordatorio y revisar evolución antes del vencimiento"})));

$("clientSearch").oninput=renderClients;$("riskFilter").onchange=renderClients;$("quotaSearch").oninput=renderQuotas;$("gpsClient").onchange=updateGpsCode;
$("clientRows").addEventListener("click",e=>{const b=e.target.closest("[data-client-detail]");if(b)openClientDetail(b.dataset.clientDetail)});
$("quotaRows").addEventListener("click",e=>{const b=e.target.closest("[data-client-detail]");if(b)openClientDetail(b.dataset.clientDetail)});
$("closeDetail").onclick=()=>$("detailDialog").close();
$("selectAllClients").onchange=e=>document.querySelectorAll(".client-select").forEach(c=>c.checked=e.target.checked);
$("selectAllQuotas").onchange=e=>document.querySelectorAll(".quota-select").forEach(c=>c.checked=e.target.checked);
function exportClientRows(rows,filename="clientes_seleccionados.csv"){
 downloadCSV(filename,["codigo_cliente","fecha_corte","probabilidad"],rows.map(r=>({codigo_cliente:r.codigo_cliente,fecha_corte:r.fecha_corte,probabilidad:r.probability.toFixed(6)})));
}
function exportQuotaRows(rows,filename="cuotas_seleccionadas.csv"){
 downloadCSV(filename,["codigo_cliente","n_cuota","fecha_esperada","probabilidad"],rows.map(r=>({codigo_cliente:r.codigo_cliente,n_cuota:r.n_cuota,fecha_esperada:r.fecha_esperada,probabilidad:r.probability.toFixed(6)})));
}
$("exportFilteredClients").onclick=()=>exportClientRows(visibleClients(),"clientes_filtrados.csv");
$("exportSelectedClients").onclick=()=>{const ids=new Set([...document.querySelectorAll(".client-select:checked")].map(x=>x.value));if(!ids.size){alert("Selecciona al menos un cliente.");return}exportClientRows(clientResults.filter(x=>ids.has(x.codigo_cliente)),"clientes_seleccionados.csv")};
$("exportFilteredQuotas").onclick=()=>exportQuotaRows(visibleQuotas(),"cuotas_filtradas.csv");
$("exportSelectedQuotas").onclick=()=>{const keys=new Set([...document.querySelectorAll(".quota-select:checked")].map(x=>`${x.dataset.client}|${x.dataset.installment}|${x.dataset.due}`));if(!keys.size){alert("Selecciona al menos una cuota.");return}exportQuotaRows(quotaResults.filter(x=>keys.has(`${x.codigo_cliente}|${x.n_cuota}|${x.fecha_esperada}`)),"cuotas_seleccionadas.csv")};

function fmtMetric(v){return v===null||v===undefined||!Number.isFinite(v)?"N/D":(v*100).toFixed(1)+"%";}
function renderModelEvaluation(){
 if(!evaluationResults)return;const r=evaluationResults,b=r.baseline,m=r.ml;
 $("trainN").textContent=r.trainCount.toLocaleString("es-PE");$("testN").textContent=r.testContracts.toLocaleString("es-PE");$("testPos").textContent=r.testPositives.toLocaleString("es-PE");
 $("baseRecall").textContent=fmtMetric(b.recall20);$("basePrecision").textContent=fmtMetric(b.precision20);$("baseAccuracy").textContent=fmtMetric(b.accuracy);
 $("mlRecall").textContent=m?fmtMetric(m.recall20):"N/D";$("mlPrecision").textContent=m?fmtMetric(m.precision20):"N/D";$("mlAccuracy").textContent=m?fmtMetric(m.accuracy):"N/D";
 $("modelStatus").textContent="● Backtest temporal calculado";
 $("modelCaveat").textContent=`Evaluación reproducible a nivel de ${r.testContracts.toLocaleString("es-PE")} contratos (con ${r.testCount.toLocaleString("es-PE")} cuotas observadas) entre ${r.dates.testStart} y ${r.dates.testEnd}. Entrenamiento: ${r.trainCount.toLocaleString("es-PE")} cuotas hasta ${r.dates.trainEnd}. Se excluyen cuotas sin resultado observable, en curso y refinanciadas. Las métricas corresponden a este corte histórico y no garantizan rendimiento futuro.`;
 $("gpsModelStatus").textContent=`● ${gpsFeatureByUnit.size} unidad(es) consultada(s) en esta sesión; sin histórico GPS emparejado`;
}
function exportEvaluation(){if(!evaluationResults)return;const r=evaluationResults;const payload={generatedAt:new Date().toISOString(),method:"Regresión logística supervisada con estandarización y regularización L2",target:"Cuota completada con >=7 días de atraso",features:r.features,dates:r.dates,train:{rows:r.trainCount,positive:r.trainPositives},test:{contracts:r.testContracts,installments:r.testCount,positiveContracts:r.testPositives},baselinePayments:r.baseline,logisticPayments:r.ml,gpsEnhanced:{status:"NO VALIDADO",reason:"No hay variables GPS históricas emparejadas por contrato y corte temporal; no se inventa uplift."}};downloadText("rutacuota_evaluacion_modelos.json",JSON.stringify(payload,null,2),"application/json;charset=utf-8");}
function exportBacktest(){if(!evaluationResults)return;const r=evaluationResults,rows=[];const add=(name,m)=>{if(m)rows.push({modelo:name,contratos_test:m.n,positivos:m.positives,seleccion_top20:m.k,atrasos_capturados:m.found,recall_at_20:m.recall20,precision_at_20:m.precision20,precision_umbral_50:m.precision,recall_umbral_50:m.recall,accuracy_umbral_50:m.accuracy})};add("Baseline pagos",r.baseline);add("Regresion logistica pagos",r.ml);downloadCSV("rutacuota_backtest_temporal.csv",["modelo","contratos_test","positivos","seleccion_top20","atrasos_capturados","recall_at_20","precision_at_20","precision_umbral_50","recall_umbral_50","accuracy_umbral_50"],rows);}
function exportModelScores(){if(!evaluationResults)return;const rows=evaluationResults.clientScores.map(x=>({codigo_cliente:x.codigo_cliente,score_logistico_no_calibrado:x.modelProbability===null?"":x.modelProbability.toFixed(6),score_baseline:x.baselineProbability.toFixed(6),nota:"Score experimental para ranking; no es probabilidad calibrada"}));downloadCSV("rutacuota_scores_modelo_clientes.csv",["codigo_cliente","score_logistico_no_calibrado","score_baseline","nota"],rows);}
function downloadText(filename,text,type){const blob=new Blob([text],{type}),a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
$("exportEvaluation").onclick=exportEvaluation;$("exportBacktest").onclick=exportBacktest;$("exportModelScores").onclick=exportModelScores;

function gpsRouteSvg(positions){
 const valid=positions.map(p=>({lat:Number(p.lat),lng:Number(p.lng),t:p.t})).filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180);
 if(!valid.length)return `<div class="gps-map-empty"><span>🚗</span><b>Sin coordenadas disponibles</b><small>La API no devolvió posiciones con latitud y longitud válidas para esta semana. Esto no significa cero actividad.</small></div>`;
 valid.sort((a,b)=>String(a.t||"").localeCompare(String(b.t||"")));
 const first=valid[0],last=valid[valid.length-1];
 return `<section class="gps-map-wrap"><div class="gps-map-caption"><div><b>Mapa de recorrido</b><small>Cartografía OpenStreetMap · posiciones originales de la API</small></div><span>${valid.length.toLocaleString("es-PE")} posiciones</span></div><div id="gpsLeafletMap" class="gps-leaflet-map" role="application" aria-label="Mapa interactivo del recorrido GPS"></div><div class="gps-map-legend"><span><i class="gps-dot-start"></i> Inicio · ${esc(first.t||"")}</span><span><i class="gps-dot-end"></i> Última señal · ${esc(last.t||"")}</span><a href="https://www.openstreetmap.org/?mlat=${first.lat}&mlon=${first.lng}#map=13/${first.lat}/${first.lng}" target="_blank" rel="noopener">Abrir zona en OpenStreetMap ↗</a></div></section>`;
}
function mountGpsLeafletMap(positions){
 const el=$("gpsLeafletMap");if(!el)return;
 const valid=positions.map(p=>({lat:Number(p.lat),lng:Number(p.lng),t:p.t})).filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180).sort((a,b)=>String(a.t||"").localeCompare(String(b.t||"")));
 if(!valid.length)return;
 if(!window.L){el.innerHTML='<div class="map-fallback">No se pudo cargar el mapa. Comprueba tu conexión a internet y recarga la consulta.</div>';return}
 if(window.rutaCuotaMap){window.rutaCuotaMap.remove();window.rutaCuotaMap=null}
 const map=L.map(el,{scrollWheelZoom:true}).setView([valid[0].lat,valid[0].lng],13);
 window.rutaCuotaMap=map;
 L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}).addTo(map);
 const sampled=valid.length>2500?valid.filter((_,i)=>i===0||i===valid.length-1||i%Math.ceil(valid.length/2500)===0):valid;
 const latlngs=sampled.map(p=>[p.lat,p.lng]);
 const line=L.polyline(latlngs,{color:"#16834b",weight:5,opacity:.88,lineCap:"round",lineJoin:"round"}).addTo(map);
 const first=valid[0],last=valid[valid.length-1];
 L.circleMarker([first.lat,first.lng],{radius:9,color:"#fff",weight:3,fillColor:"#16834b",fillOpacity:1}).addTo(map).bindPopup(`<b>Inicio del periodo</b><br>${esc(first.t||"")}`);
 L.circleMarker([last.lat,last.lng],{radius:9,color:"#fff",weight:3,fillColor:"#e18b36",fillOpacity:1}).addTo(map).bindPopup(`<b>Última señal recibida</b><br>${esc(last.t||"")}`);
 map.fitBounds(line.getBounds().pad(.16),{maxZoom:15});
 setTimeout(()=>map.invalidateSize(),120);
}

$("gpsConfig").onclick=()=>$("configDialog").showModal();
$("queryGps").onclick=async()=>{
 const code=$("gpsCode").value;if(!code){gpsMessage("Este cliente no tiene código de unidad asociado en el Excel.",true);return}
 $("queryGps").disabled=true;$("queryGps").textContent="Consultando…";$("apiState").textContent="● Consultando";
 try{
  const from="2026-11-02T00:00:00-05:00",to="2026-11-09T00:00:00-05:00";
  const res=await fetch(`/api/gps?code=${encodeURIComponent(code)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  const raw=await res.text();let data;try{data=JSON.parse(raw)}catch{throw new Error(`Millennium respondió algo que no es JSON (HTTP ${res.status}): ${raw.slice(0,220)||"respuesta vacía"}`)}if(!res.ok)throw new Error([data.error||`HTTP ${res.status}`,data.detail].filter(Boolean).join(" — "));
  const items=data.historial?.items||[],positions=items.flatMap(i=>i.positions||[]),events=data.eventos?.items||[];
  const distance=items.reduce((s,i)=>s+Number(i.stats?.distance||0),0);
  const gpsFeatures=window.RutaCuotaAnalytics.gpsFeatures(data);gpsFeatureByUnit.set(code,gpsFeatures);
  $("gpsModelStatus").textContent=`● ${gpsFeatureByUnit.size} unidad(es) consultada(s) en esta sesión; sin histórico GPS emparejado`;
  $("apiState").textContent="● API conectada";
  $("gpsResult").innerHTML=`<b>Consulta exitosa · Unidad ${esc(code)}</b><div class="gps-stats"><div><b>${positions.length.toLocaleString("es-PE")}</b><small>Posiciones GPS</small></div><div><b>${distance.toFixed(1)} km</b><small>Distancia reportada por API</small></div><div><b>${events.length}</b><small>Eventos recibidos</small></div><div><b>${new Set(positions.map(p=>String(p.t||"").slice(0,10))).size}</b><small>Días con señal</small></div></div><div class="gps-stats gps-feature-stats"><div><b>${gpsFeatures.daysWithSignal}</b><small>Días activos observados</small></div><div><b>${gpsFeatures.distanceKm===null?"N/D":gpsFeatures.distanceKm.toFixed(1)+" km"}</b><small>Distancia de API</small></div><div><b>${gpsFeatures.coverage==="observed"?"Disponible":"Sin datos"}</b><small>Cobertura</small></div></div>${gpsRouteSvg(positions)}<p class="gps-map-note">El mapa dibuja las coordenadas devueltas por Millennium Tracker sobre calles de OpenStreetMap. La línea conecta puntos GPS y no demuestra por sí sola el trayecto exacto entre señales. La falta de puntos significa telemetría no disponible, no inactividad.</p><details><summary>Ver eventos recientes</summary><pre>${esc(JSON.stringify(events.slice(0,12),null,2))}</pre></details><details><summary>Ver últimas posiciones recibidas</summary><pre>${esc(JSON.stringify(positions.slice(-15).reverse(),null,2))}</pre></details>`;
  mountGpsLeafletMap(positions);
 }catch(e){$("apiState").textContent="● API con error";gpsMessage(e.message,true)}
 finally{$("queryGps").disabled=false;$("queryGps").textContent="Consultar semana GPS ↗"}
};
function gpsMapMarkup(positions){
 const pts=positions.map(p=>({lat:Number(p.lat),lng:Number(p.lng),t:p.t})).filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180);
 if(!pts.length)return `<div class="gps-map-empty">🚗 No hay coordenadas disponibles para dibujar una trayectoria en esta semana.</div>`;
 pts.sort((a,b)=>String(a.t||"").localeCompare(String(b.t||"")));
 const minLat=Math.min(...pts.map(p=>p.lat)),maxLat=Math.max(...pts.map(p=>p.lat));
 const minLng=Math.min(...pts.map(p=>p.lng)),maxLng=Math.max(...pts.map(p=>p.lng));
 const dx=maxLng-minLng||0.0001,dy=maxLat-minLat||0.0001;
 const xy=p=>({x:30+(p.lng-minLng)/dx*640,y:250-(p.lat-minLat)/dy*210});
 const coords=pts.map(p=>{const q=xy(p);return `${q.x.toFixed(1)},${q.y.toFixed(1)}`}).join(" ");
 const first=xy(pts[0]),last=xy(pts[pts.length-1]);
 return `<div class="gps-map-wrap"><div class="gps-map-caption"><b>🚗 Trayectoria GPS</b><span>${pts.length.toLocaleString("es-PE")} posiciones · esquema sin mapa base</span></div><svg class="gps-route-map" viewBox="0 0 700 290" role="img" aria-label="Trayectoria GPS dibujada a partir de las coordenadas recibidas"><defs><pattern id="gpsGrid" width="35" height="35" patternUnits="userSpaceOnUse"><path d="M 35 0 L 0 0 0 35" fill="none" stroke="#e6eee8" stroke-width="1"/></pattern></defs><rect width="700" height="290" rx="12" fill="#f6faf7"/><rect width="700" height="290" rx="12" fill="url(#gpsGrid)"/><polyline points="${coords}" fill="none" stroke="#2f8050" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/><circle cx="${first.x}" cy="${first.y}" r="8" fill="#fff" stroke="#26834d" stroke-width="4"/><circle cx="${last.x}" cy="${last.y}" r="8" fill="#fff" stroke="#d58a35" stroke-width="4"/><text x="${Math.min(first.x+12,620)}" y="${Math.max(first.y-12,16)}" font-size="11" fill="#247447" font-weight="700">INICIO</text><text x="${Math.min(last.x+12,620)}" y="${Math.max(last.y-12,16)}" font-size="11" fill="#a96a20" font-weight="700">ÚLTIMO PUNTO</text></svg><div class="gps-map-legend"><span><i class="gps-dot-start"></i> Primera señal</span><span><i class="gps-dot-end"></i> Última señal</span></div></div>`;
}
function gpsMessage(msg,error){$("gpsResult").innerHTML=`<b class="${error?"gps-error":""}">${esc(msg)}</b><p>Verifica que el servidor esté iniciado, que el token nuevo esté configurado en .env y que la API key tenga permiso <code>code</code> y ventana <code>all</code>.</p>`}

// Copiloto conversacional local: responde usando únicamente métricas del conjunto cargado.
function addChatMessage(role,text){
 const box=$("aiChatMessages");if(!box)return;
 const item=document.createElement("div");item.className=`chat-msg ${role}`;
 const label=document.createElement("b");label.textContent=role==="assistant"?"✳ RutaCuota AI":"Tú";
 const body=document.createElement("p");body.textContent=text;
 item.append(label,body);box.appendChild(item);box.scrollTop=box.scrollHeight;
}
function answerCopilot(question){
 const q=question.toLowerCase();
 const critical=clientResults.filter(x=>x.level==="Crítico").length;
 const high=clientResults.filter(x=>x.level==="Alto").length;
 const elevated=[...clientResults].filter(x=>x.probability>=.5).sort((a,b)=>b.probability-a.probability);
 const late=clientResults.filter(x=>x.late7>0).length;
 const avg=clientResults.length?clientResults.reduce((s,x)=>s+x.probability,0)/clientResults.length:0;
 if(/gps|señal|telemetr|ubicaci|mapa/.test(q))return "La vista GPS consulta la semana adicional del 02 al 08 de noviembre de 2026 y muestra las coordenadas recibidas sobre OpenStreetMap. Una ausencia de señal no equivale a cero kilómetros ni a vehículo detenido. En esta versión, la telemetría se visualiza y resume, pero todavía no modifica el score de riesgo: falta consultar y validar la cobertura de toda la flota.";
 if(/prior|contact|primero|alerta|accion|acción/.test(q)){
  const top=elevated.slice(0,5);
  return `Hay ${elevated.length} clientes con riesgo estimado alto o crítico (${critical} críticos y ${high} altos). Recomiendo que cobranzas revise primero estos casos: ${top.length?top.map(x=>`${x.codigo_cliente} (${pct(x.probability)})`).join(", "):"no hay casos en esos niveles"}. Verifica el historial y la fecha de vencimiento antes de contactar; la puntuación es una señal experimental, no una decisión automática.`;
 }
 if(/promedio|cartera|riesgo|nivel|resumen/.test(q))return `La cartera contiene ${clientResults.length} clientes y ${quotaResults.length} cuotas en la plantilla. El riesgo medio heurístico es ${pct(avg)}; ${late} clientes tienen al menos un atraso histórico de 7 o más días. Los niveles alto y crítico suman ${high+critical} clientes. Estas cifras describen el conjunto cargado y no son probabilidades calibradas.`;
 if(/refinan/.test(q))return "Las cuotas con estado «Refinanciada» no deben tratarse como impago, de acuerdo con las reglas del reto. El análisis actual las separa de los atrasos completados.";
 if(/modelo|ia|inteligencia|entren|recall|20%/.test(q)){if(evaluationResults){const b=evaluationResults.baseline,m=evaluationResults.ml;return `El backtest temporal agrupa a nivel de contrato. En ${evaluationResults.testContracts} contratos de prueba, el baseline de pagos capturó ${b.found} de ${b.positives} contratos con atraso ≥7 días dentro del 20% priorizado (Recall@20% ${(b.recall20*100).toFixed(1)}%). La regresión logística capturó ${m.found} (${(m.recall20*100).toFixed(1)}%). El GPS aún no se incluye en el score porque no tenemos telemetría histórica emparejada para entrenar y validar sin fuga temporal.`;}return "El módulo de evaluación está calculando el backtest temporal.";}
 if(/ayuda|puedes|hola|qué puedes/.test(q))return "Puedo resumir la cartera, explicar niveles de riesgo, listar prioridades, aclarar el tratamiento de refinanciaciones y explicar qué significan los datos GPS faltantes. Prueba los accesos rápidos o pregunta con tus propias palabras.";
 return "Puedo responder sobre riesgo de cartera, clientes prioritarios, atrasos históricos, refinanciaciones y telemetría GPS. Para evitar inventar datos, limita la consulta a esas áreas del proyecto.";
}
function initCopilotChat(){
 const form=$("aiChatForm"),input=$("aiChatInput");if(!form||!input)return;
 form.addEventListener("submit",e=>{e.preventDefault();const q=input.value.trim();if(!q)return;addChatMessage("user",q);input.value="";setTimeout(()=>addChatMessage("assistant",answerCopilot(q)),180)});
 document.querySelectorAll("[data-chat-prompt]").forEach(b=>b.addEventListener("click",()=>{input.value=b.dataset.chatPrompt;form.requestSubmit()}));
}
initCopilotChat();

async function init(){
 try{
  const [h,c,q]=await Promise.all([fetch("data/historial.json"),fetch("data/plantilla_clientes.json"),fetch("data/plantilla_cuotas.json")]);
  if(!h.ok||!c.ok||!q.ok)throw Error("No se pudieron leer los archivos de datos.");
  [historyRows,clientTemplate,quotaTemplate]=await Promise.all([h.json(),c.json(),q.json()]);
  buildPredictions();
  if(window.RutaCuotaAnalytics){evaluationResults=window.RutaCuotaAnalytics.run(historyRows,clientTemplate,quotaTemplate);renderModelEvaluation();}
  render();
  const initial=location.hash.replace("#","");if(viewNames[initial])showView(initial);
 }catch(e){document.querySelector("main").innerHTML=`<h2>No se pudieron cargar los datos</h2><p>${esc(e.message)}</p><p>Ejecuta el proyecto con <code>npm start</code> desde su carpeta. No abras index.html directamente con file://.</p>`}
}
init();