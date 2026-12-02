/* RutaCuota Analytics: modelo logístico supervisado con validación temporal.
 * Etiqueta: cuota completada con >=7 días de atraso. Solo outcomes observados.
 * Las variables se calculan exclusivamente con cuotas anteriores al objetivo.
 */
(function(global){
 'use strict';
 const CUT='2026-11-01', TRAIN_END='2026-10-15', TEST_START='2026-10-16', TEST_END='2026-10-31';
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const sigmoid=x=>1/(1+Math.exp(-clamp(x,-25,25)));
 const validOutcome=r=>Boolean(r.fecha_completada)&&r.dias_atraso!==null&&r.dias_atraso!==undefined&&!String(r.comentario||'').toLowerCase().includes('en curso')&&r.comentario!=='Refinanciada';
 function vectorFor(rows,client,asOf){
  const prior=rows.filter(r=>r.cliente===client&&r.fecha_esperada<asOf&&validOutcome(r)).sort((a,b)=>a.fecha_esperada.localeCompare(b.fecha_esperada));
  const recent=prior.slice(-4), n=prior.length, late7=prior.filter(r=>Number(r.dias_atraso)>=7).length, late3=prior.filter(r=>Number(r.dias_atraso)>=3).length;
  const avg=n?prior.reduce((s,r)=>s+Number(r.dias_atraso||0),0)/n:0;
  const partial=rows.filter(r=>r.cliente===client&&r.fecha_esperada<asOf&&Number(r.n_pagos)>0&&!r.fecha_completada&&String(r.comentario||'').toLowerCase().includes('en curso')).length;
  const recentLate=recent.filter(r=>Number(r.dias_atraso)>=3).length;
  const early=prior.filter(r=>Number(r.dias_atraso)<0).length;
  return [Math.min(n,12)/12, n?late7/n:0, n?late3/n:0, clamp(avg,-5,30)/30, recent.length?recentLate/recent.length:0, Math.min(partial,4)/4, n?early/n:0];
 }
 function fit(samples){
  if(samples.length<30)return null;
  const dim=samples[0].x.length, mu=Array(dim).fill(0), sd=Array(dim).fill(0);
  for(const s of samples)s.x.forEach((v,i)=>mu[i]+=v/samples.length);
  for(const s of samples)s.x.forEach((v,i)=>sd[i]+=(v-mu[i])**2/samples.length);
  for(let i=0;i<dim;i++)sd[i]=Math.sqrt(sd[i])||1;
  const w=Array(dim+1).fill(0), lr=.08, lambda=.025;
  for(let epoch=0;epoch<1600;epoch++){
   const grad=Array(dim+1).fill(0);
   for(const s of samples){const z=w[0]+s.x.reduce((a,v,i)=>a+w[i+1]*(v-mu[i])/sd[i],0),err=sigmoid(z)-s.y;grad[0]+=err;for(let i=0;i<dim;i++)grad[i+1]+=err*(s.x[i]-mu[i])/sd[i];}
   w[0]-=lr*grad[0]/samples.length;
   for(let i=0;i<dim;i++)w[i+1]-=lr*(grad[i+1]/samples.length+lambda*w[i+1]);
  }
  return {w,mu,sd};
 }
 function predict(model,x){if(!model)return null;return sigmoid(model.w[0]+x.reduce((a,v,i)=>a+model.w[i+1]*(v-model.mu[i])/model.sd[i],0));}
 function heuristic(x){const [n,l7,l3,avg,recent,partial,early]=x;return sigmoid(-2.2+n*.35+l7*2.0+l3*.75+avg*1.15+recent*.8+partial*.45-early*.45);}
 function metrics(scored){
  const ranked=scored.slice().sort((a,b)=>b.p-a.p), k=Math.max(1,Math.ceil(ranked.length*.2)), top=ranked.slice(0,k), positives=scored.filter(x=>x.y===1).length, found=top.filter(x=>x.y===1).length;
  let tp=0,fp=0,fn=0,tn=0;for(const x of scored){const pred=x.p>=.5;if(pred&&x.y)tp++;else if(pred&&!x.y)fp++;else if(!pred&&x.y)fn++;else tn++;}
  return {n:scored.length,positives,k,found,recall20:positives?found/positives:null,precision20:top.length?found/top.length:null,precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null,accuracy:scored.length?(tp+tn)/scored.length:null,topCodes:top.slice(0,12).map(x=>({cliente:x.cliente,score:x.p,label:x.y}))};
 }
 function run(history,clients,quotas){
  const observed=history.filter(validOutcome).sort((a,b)=>a.fecha_esperada.localeCompare(b.fecha_esperada));
  const train=observed.filter(r=>r.fecha_esperada<=TRAIN_END).map(r=>({x:vectorFor(history,r.cliente,r.fecha_esperada),y:Number(r.dias_atraso)>=7?1:0}));
  const test=observed.filter(r=>r.fecha_esperada>=TEST_START&&r.fecha_esperada<=TEST_END).map(r=>({cliente:r.cliente,x:vectorFor(history,r.cliente,r.fecha_esperada),y:Number(r.dias_atraso)>=7?1:0}));
  const model=fit(train);
  // Agrega cuotas del periodo a nivel contrato: positivo si al menos una cuota
  // completada del contrato registra >=7 días de atraso en la ventana de test.
  const contractMap=new Map();
  for(const s of test){const row=contractMap.get(s.cliente)||{cliente:s.cliente,y:0,base:0,ml:0};row.y=Math.max(row.y,s.y);row.base=Math.max(row.base,heuristic(s.x));row.ml=Math.max(row.ml,predict(model,s.x)||0);contractMap.set(s.cliente,row);}
  const contractTest=[...contractMap.values()];
  const baseline=contractTest.map(s=>({cliente:s.cliente,y:s.y,p:s.base}));
  const ml=contractTest.map(s=>({cliente:s.cliente,y:s.y,p:s.ml}));
  const clientScores=clients.map(c=>{const x=vectorFor(history,c.codigo_cliente,CUT);return {...c,modelFeatures:x,modelProbability:predict(model,x),baselineProbability:heuristic(x)}});
  const quotaScores=quotas.map(q=>{const x=vectorFor(history,q.codigo_cliente,CUT);return {...q,modelFeatures:x,modelProbability:predict(model,x),baselineProbability:heuristic(x)}});
  return {model,trainCount:train.length,testCount:test.length,testContracts:contractTest.length,trainPositives:train.filter(s=>s.y).length,testPositives:contractTest.filter(s=>s.y).length,baseline:metrics(baseline),ml:model?metrics(ml):null,clientScores,quotaScores,dates:{trainEnd:TRAIN_END,testStart:TEST_START,testEnd:TEST_END,cut:CUT},features:['cuotas_previas','tasa_atraso_7d','tasa_atraso_3d','demora_media','atrasos_recientes','cuotas_parciales','tasa_pago_adelantado']};
 }
 function gpsFeatures(payload){
  const items=payload?.historial?.items||[], positions=items.flatMap(i=>i.positions||[]), events=payload?.eventos?.items||[];
  const days=new Set(positions.map(p=>String(p.t||p.timestamp||'').slice(0,10)).filter(Boolean));
  const distance=items.reduce((s,i)=>s+Number(i.stats?.distance||0),0);
  return {positions:positions.length,daysWithSignal:days.size,distanceKm:Number.isFinite(distance)?distance:null,events:events.length,coverage:positions.length?'observed':'missing',capturedAt:new Date().toISOString()};
 }
 global.RutaCuotaAnalytics={run,gpsFeatures};
})(window);
