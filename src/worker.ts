import { DurableObject } from "cloudflare:workers";
interface Env { ASSETS: Fetcher; STORE: DurableObjectNamespace; ADMIN_PASSWORD: string; WALL_TOKEN: string }
const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"};
const json=(x:unknown,status=200,extra:Record<string,string>={})=>Response.json(x,{status,headers:{...headers,...extra}});
const cors={"Access-Control-Allow-Origin":"*"};
const TTL=30*86400;
const enc=new TextEncoder();
async function signature(value:string,e:Env){const key=await crypto.subtle.importKey('raw',enc.encode(e.ADMIN_PASSWORD),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('northstar-session:'+value))),x=>x.toString(16).padStart(2,'0')).join('')}
function equal(a:string,b:string){let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0}
async function authorized(r:Request,e:Env){if(!e.ADMIN_PASSWORD)return false;const cookie=(r.headers.get('Cookie')||'').match(/(?:^|;\s*)northstar_session=([^;]+)/)?.[1]||'';const [expiry,nonce,sig]=cookie.split('.');if(!/^\d+$/.test(expiry||'')||!nonce||!sig||Number(expiry)<=Date.now()/1000)return false;return equal(sig,await signature(expiry+'.'+nonce,e))}
function loginPage(error=false){return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Northstar OKR</title><style>body{font:16px system-ui;background:#f5f5f7;display:grid;place-items:center;min-height:95vh;margin:0}form{background:white;padding:36px;border-radius:20px;width:min(300px,75vw);box-shadow:0 8px 40px #0001}input,button{box-sizing:border-box;width:100%;padding:14px;margin-top:12px;border:1px solid #ddd;border-radius:10px;font:inherit}button{background:#222;color:white}p{color:#666}</style><form method="post" action="/login"><h1>Northstar OKR</h1><p>登录后 30 天内无需重复输入密码。</p>${error?'<p role="alert">密码错误，请重试。</p>':''}<input type="password" name="password" autocomplete="current-password" placeholder="管理密码" required autofocus><button>登录</button></form></html>`,{status:error?401:200,headers:{...headers,'Referrer-Policy':'same-origin','Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}})}
function valid(x:any){return x?.state&&Array.isArray(x.state.krs)&&x?.snapshot&&Array.isArray(x.snapshot.krs)}
function dashboardLocalDay(){return new Date(Date.now()+8*3600000).toISOString().slice(0,10)}

// NORTHSTAR_WALL_TREND_QUANT_V19: seven calendar days with actual quantities from saved tasks.
function recentQuantityHistory(doc:any,today:string){
 const state=doc?.state||{};
 const tasks=Array.isArray(state.customTasks)?state.customTasks:[];
 const parents=new Map((Array.isArray(state.weekTasks)?state.weekTasks:[]).map((x:any)=>[x.id,x]));
 const krs=new Map((Array.isArray(state.krs)?state.krs:[]).map((x:any)=>[x.id,x]));
 const weeks=new Map((Array.isArray(doc?.snapshot?.weeks)?doc.snapshot.weeks:[]).map((x:any)=>[Number(x.n),x]));
 const counts=state.tasks||{};
 const base=Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7))-1,Number(today.slice(8,10)));
 return Array.from({length:7},(_,i)=>{
  const date=new Date(base-(6-i)*86400000).toISOString().slice(0,10);
  const quantities=new Map<string,{unit:string,actual:number,planned:number}>();
  let done=0,total=0;
  for(const task of tasks){
   if(!task?.id||task.parentWeekId&&!parents.has(task.parentWeekId))continue;
   const parent:any=parents.get(task.parentWeekId);
   const kr:any=krs.get(parent?.krId||task.krId);
   let unit=String(task.progressMode==="count"?(task.progressUnit||kr?.unit||"页"):(kr?.unit||"项")).slice(0,10);
   let actual=0,planned=1,completed=false;
   if(task.progressMode==="count"){
    const records=Array.isArray(task.progressHistory)?task.progressHistory:[];
    const amount=(forDate:string)=>(records as any[]).filter((r:any)=>r.date===forDate).reduce((n:number,r:any)=>n+(Number(r.delta)||0),0);
    const worked=records.some((r:any)=>r.date===date);
    const week:any=weeks.get(Number(parent?.week));
    const started=(!task.date||task.date<=date)&&(!week||week.start<=date&&date<=week.end);
    let finish="",cumulative=0;
    for(const r of [...records].sort((a:any,b:any)=>String(a.date).localeCompare(String(b.date)))){
     cumulative+=Number(r.delta)||0;
     if(cumulative>=Math.max(1,Number(task.progressGoal)||1)){finish=String(r.date||"");break}
    }
    if(!worked&&!(started&&(!finish||date<=finish)))continue;
    actual=Math.max(0,amount(date));
    const prior=Math.max(0,records.filter((r:any)=>r.date<date).reduce((n:number,r:any)=>n+(Number(r.delta)||0),0));
    const goal=Math.max(1,Number(task.progressGoal)||1);
    const daily=Number(task.dailyGoal);
    const fallback=Number.isInteger(daily)&&daily>0?daily:20;
    const overrides=task.progressDailyGoals||{};
    const selected=Object.prototype.hasOwnProperty.call(overrides,date)?Number(overrides[date]):null;
    planned=selected!==null&&Number.isInteger(selected)&&selected>0?selected:Math.max(1,Math.min(fallback,Math.max(1,goal-prior)));
    completed=actual>=planned;
   }else{
    const carried=task.date!==date&&(task.autoCarryHistory||[]).some((x:any)=>x.from===date);
    if(task.date!==date&&!carried)continue;
    const explicit=Number(task.quantity);
    if(Number.isInteger(explicit)&&explicit>0)planned=explicit;
    else if(parent&&!parent.quantitySplit){
     const siblings=tasks.filter((x:any)=>x.parentWeekId===parent.id);
     if(siblings.length===1&&!parent.creditPending&&Number(parent.quantity)>1)
      planned=Math.floor(Number(parent.quantity));
     else if(parent.creditPending&&Array.isArray(parent.creditStepIds)&&parent.creditStepIds.includes(task.id)){
      planned=Math.max(1,Math.floor((Number(parent.creditBase)||1)/Math.max(1,parent.creditStepIds.length)));
     }
    }
    completed=!carried&&!!counts[task.id];
    actual=completed?planned:0;
   }
   total++;if(completed)done++;
   const existing=quantities.get(unit)||{unit,actual:0,planned:0};
   existing.actual+=actual;existing.planned+=planned;quantities.set(unit,existing);
  }
  return {date,done,total,quantities:[...quantities.values()].sort((a,b)=>b.actual-a.actual||b.planned-a.planned)};
 });
}

// NORTHSTAR_WALL_SYNC_V20: build all task rows from the authoritative saved task state,
// never from stale client snapshots. Deletion immediately removes the task from the wallpaper.
function snapshotForWallpaper(doc:any, day:string){
 const base=doc?.snapshot;
 if(!base || typeof base!=="object")return base;
 const state=doc?.state||{};
 const tasks=Array.isArray(state.customTasks)?state.customTasks:[];
 const parents=new Map<string,any>((Array.isArray(state.weekTasks)?state.weekTasks:[]).map((p:any)=>[String(p.id),p]));
 const krs=new Map<string,any>((Array.isArray(state.krs)?state.krs:[]).map((k:any)=>[String(k.id),k]));
 const detailFor=(t:any)=>{
  const parent:any=parents.get(String(t.parentWeekId)),kr:any=krs.get(String(parent?.krId||t.krId));
  let amount=Number(t.quantity),planned=Number.isInteger(amount)&&amount>0?amount:1;
  if(!(amount>0)&&parent&&!parent.quantitySplit){
   const siblings=tasks.filter((x:any)=>x.parentWeekId===parent.id);
   if(siblings.length===1&&!parent.creditPending&&Number(parent.quantity)>1)planned=Math.floor(Number(parent.quantity));
  }
  return {unit:String(kr?.unit||'项').slice(0,12),planned};
 };
 const weeks=Array.isArray(base.weeks)?base.weeks:[];
 const doneFlags=state.tasks||{};
 const steps:any[]=[];
 for(const task of tasks){
  if(!task?.id||task.parentWeekId&&!parents.has(String(task.parentWeekId)))continue;
  if(task.progressMode!=="count"){
   const detail=detailFor(task),isDone=!!doneFlags[task.id];
   steps.push({id:task.id,parentWeekId:task.parentWeekId,date:task.date||"",
    title:task.title||"",done:isDone,percent:isDone?100:0,
    unit:detail.unit,planned:detail.planned,actual:isDone?detail.planned:0,progressMode:"check"});
   for(const entry of Array.isArray(task.autoCarryHistory)?task.autoCarryHistory:[]){
    if(!entry?.from||entry.from===task.date)continue;
    if(steps.some((x:any)=>x.id===String(task.id)+"@carry@"+entry.from))continue;
    steps.push({id:String(task.id)+"@carry@"+entry.from,parentWeekId:task.parentWeekId,date:entry.from,
      title:String(task.title||""),done:false,percent:0,carried:true,
      unit:detail.unit,planned:detail.planned,actual:0,progressMode:"check"});
   }
   continue;
  }
  const records=Array.isArray(task.progressHistory)?task.progressHistory:[];
  const dates=new Set<string>(records.map((r:any)=>String(r?.date||"")).filter(Boolean));
  if(task.date)dates.add(String(task.date));
  const parent=parents.get(String(task.parentWeekId));
  const wk=weeks.find((w:any)=>Number(w.n)===Number(parent?.week));
  const totalGoal=Math.max(1,Number(task.progressGoal)||1);
  let cumulative=0,finished="";
  for(const row of [...records].sort((a:any,b:any)=>String(a.date).localeCompare(String(b.date)))){
   cumulative+=Number(row.delta)||0;
   if(cumulative>=totalGoal){finished=String(row.date||"");break}
  }
  const activeToday=(!wk||wk.start<=day&&day<=wk.end)&&(!task.date||task.date<=day)&&
    (!finished||day<=finished)&&!((Number(task.progressAmount)||0)>=totalGoal&&!finished);
  if(activeToday)dates.add(day);
  // Include each scheduled daily-progress occurrence in the recent 7-day tooltip.
  for(let i=0;i<7;i++){
   const dt=new Date(Date.UTC(Number(day.slice(0,4)),Number(day.slice(5,7))-1,Number(day.slice(8,10))-(6-i))).toISOString().slice(0,10);
   const active=(!wk||wk.start<=dt&&dt<=wk.end)&&(!task.date||task.date<=dt)&&(!finished||dt<=finished);
   if(active)dates.add(dt);
  }
  for(const date of dates){
   const dayAmount=Math.max(0,records.filter((r:any)=>r.date===date).reduce((n:number,r:any)=>n+(Number(r.delta)||0),0));
   const prior=Math.max(0,records.filter((r:any)=>r.date<date).reduce((n:number,r:any)=>n+(Number(r.delta)||0),0));
   const baseGoal=Number.isInteger(Number(task.dailyGoal))&&Number(task.dailyGoal)>0?Number(task.dailyGoal):20;
   const chosen=Object.prototype.hasOwnProperty.call(task.progressDailyGoals||{},date)?Number(task.progressDailyGoals[date]):null;
   const dailyGoal=chosen!==null&&Number.isInteger(chosen)&&chosen>0?chosen:Math.max(1,Math.min(baseGoal,Math.max(1,totalGoal-prior)));
   steps.push({id:String(task.id)+"@"+date,parentWeekId:task.parentWeekId,date,
    title:task.title||"",done:dayAmount>=dailyGoal,percent:Math.min(100,Math.round(dayAmount/dailyGoal*100)),
    unit:String(task.progressUnit||'页').slice(0,12),planned:dailyGoal,actual:dayAmount,progressMode:"count"});
  }
 }
 return {...base,steps,dailyHistory:recentQuantityHistory(doc,day)};
}


export class StateStore extends DurableObject<Env> {
 async fetch(r:Request){
 const p=new URL(r.url).pathname;
 if(r.method==='GET'){
 const doc=await this.ctx.storage.get<any>('doc');
 if(!doc)return json({error:'no_data_yet'},404);
 if(p==='/api/dashboard'){const day=dashboardLocalDay();return json({snapshot:snapshotForWallpaper(doc,day),revision:doc.revision+'-cf-'+day,updatedAt:doc.updatedAt},200,cors)}
 return json(doc);
 }
 const raw=await r.text();if(new TextEncoder().encode(raw).length>1000000)return json({error:'too_large'},413);
 let obj:any;try{obj=JSON.parse(raw)}catch{return json({error:'invalid_json'},400)}
 if(!valid(obj))return json({error:'bad_schema'},400);
 const doc={state:obj.state,snapshot:obj.snapshot,revision:crypto.randomUUID(),updatedAt:new Date().toISOString()};
 const result=await this.ctx.storage.transaction(async tx=>{const old=await tx.get<any>('doc');if(p==='/api/import'&&old)return false;if(p!=='/api/import'&&!old)return false;if(old)await tx.put('previous',old);await tx.put('doc',doc);return true});
 return result?json({ok:true,revision:doc.revision,updatedAt:doc.updatedAt}):json({error:'import_requires_empty_store_or_store_not_initialized'},409);
 }
}
export default {async fetch(r:Request,e:Env){
 const u=new URL(r.url),p=u.pathname;
 if(p==='/api/health')return json({ok:true,host:'cloudflare',app:'Northstar OKR'});
 if(!e.ADMIN_PASSWORD||!e.WALL_TOKEN)return json({error:'secrets_not_configured'},503);
 const admin=await authorized(r,e),wall=u.searchParams.get('token')===e.WALL_TOKEN;
 if(p==='/api/dashboard'&&r.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'GET, OPTIONS'}});
 if(p==='/api/dashboard'&&r.method==='GET'){if(!admin&&!wall)return json({error:'unauthorized'},401,cors);return e.STORE.get(e.STORE.idFromName('northstar')).fetch(r)}
 if(p==='/login'&&r.method==='GET')return admin?Response.redirect(new URL('/okr',u),302):loginPage();
 if(p==='/login'&&r.method==='POST'){
 if(r.headers.get('origin')!==u.origin)return json({error:'invalid_origin'},403);
 const form=await r.formData();if(!equal(String(form.get('password')||''),e.ADMIN_PASSWORD))return loginPage(true);
 const value=Math.floor(Date.now()/1000+TTL)+'.'+crypto.randomUUID();
 return new Response(null,{status:303,headers:{...headers,Location:'/okr','Set-Cookie':`northstar_session=${value}.${await signature(value,e)}; Path=/; Max-Age=${TTL}; HttpOnly; Secure; SameSite=Strict`}});
 }
 if(!admin&&!(wall&&['/wallpaper','/wallpaper.html'].includes(p)))return p.startsWith('/api/')?json({error:'unauthorized'},401):Response.redirect(new URL('/login',u),302);
 if(['/api/state','/api/import'].includes(p)){
 if(!['GET','POST'].includes(r.method)||p==='/api/import'&&r.method!=='POST')return json({error:'method'},405);
 if(r.method==='POST'){if(r.headers.get('sec-fetch-site')==='cross-site'||r.headers.get('origin')&&r.headers.get('origin')!==u.origin)return json({error:'invalid_origin'},403);if(!r.headers.get('content-type')?.startsWith('application/json'))return json({error:'json_required'},415)}
 return e.STORE.get(e.STORE.idFromName('northstar')).fetch(r);
 }
 if(r.method!=='GET'&&r.method!=='HEAD')return json({error:'method'},405);
 if(['/', '/index.html','/login'].includes(p))return Response.redirect(new URL('/okr',u),302);
 if(['/okr','/okr.html','/wallpaper','/wallpaper.html'].includes(p)){u.pathname=p.startsWith('/okr')?'/okr.html':'/wallpaper.html';const a=await e.ASSETS.fetch(new Request(u,r));const h=new Headers(a.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);return new Response(a.body,{status:a.status,headers:h})}
 return json({error:'not_found'},404);
 }} satisfies ExportedHandler<Env>;
