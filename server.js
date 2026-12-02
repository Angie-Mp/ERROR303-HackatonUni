// Servidor local sin dependencias: sirve el front-end y protege la API key en el servidor.
const http=require("http"),https=require("https"),fs=require("fs"),path=require("path"),url=require("url");
const root=__dirname;
function loadEnv(){const p=path.join(root,".env");if(!fs.existsSync(p))return;for(const line of fs.readFileSync(p,"utf8").split(/\r?\n/)){const m=line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2].replace(/^['"]|['"]$/g,"")}}
loadEnv();
const types={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".json":"application/json; charset=utf-8",".csv":"text/csv; charset=utf-8"};
function send(res,status,obj){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"null"});res.end(JSON.stringify(obj))}
const server=http.createServer((req,res)=>{
 const parsed=url.parse(req.url,true);
 if(req.method==="GET"&&parsed.pathname==="/api/health"){return send(res,200,{ok:true,apiKeyConfigured:Boolean(process.env.MT_API_KEY)})}
 if(req.method==="GET"&&parsed.pathname==="/api/gps"){
  const key=process.env.MT_API_KEY,code=String(parsed.query.code||"");
  if(!key)return send(res,503,{error:"Falta MT_API_KEY. Copia .env.example a .env, agrega tu token nuevo y reinicia npm start."});
  if(!/^[A-Z]{6}\d{4}$/.test(code))return send(res,400,{error:"Código inválido: debe tener seis letras y cuatro números."});
  const from=String(parsed.query.from||""),to=String(parsed.query.to||"");
  if(!from||!to)return send(res,400,{error:"Los parámetros from y to son obligatorios."});
  const target=new URL(`https://millenniumtracker.com/api/integrations/v1/code/${encodeURIComponent(code)}`);
  target.searchParams.set("from",from);target.searchParams.set("to",to);
  const request=https.request(target,{method:"GET",headers:{"X-API-Key":key,"Accept":"application/json"}},upstream=>{
   let body="";upstream.setEncoding("utf8");upstream.on("data",chunk=>body+=chunk);upstream.on("end",()=>{
    const status=upstream.statusCode||502;
    let parsed=null;try{parsed=body?JSON.parse(body):null}catch{}
    if(status<200||status>=300){
     const detail=parsed?(parsed.message||parsed.error||JSON.stringify(parsed)):body.slice(0,500);
     return send(res,502,{error:`Millennium Tracker respondió HTTP ${status}`,detail:detail||"Respuesta vacía",upstreamStatus:status});
    }
    if(!parsed)return send(res,502,{error:"Millennium Tracker devolvió una respuesta no JSON",detail:body.slice(0,500)||"Respuesta vacía"});
    return send(res,status,parsed);
   });
  });
  request.on("error",e=>send(res,502,{error:"No se pudo conectar con Millennium Tracker: "+e.message}));request.end();return;
 }
 const pathname=decodeURIComponent(parsed.pathname==="/"?"/index.html":parsed.pathname);
 const file=path.normalize(path.join(root,pathname));
 if(!file.startsWith(root)){res.writeHead(403);return res.end("Forbidden")}
 fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end("Not found")}res.writeHead(200,{"Content-Type":types[path.extname(file)]||"application/octet-stream"});res.end(data)});
});
const port=Number(process.env.PORT||3000);
server.listen(port,"127.0.0.1",()=>console.log(`RutaCuota listo en http://localhost:${port}`));