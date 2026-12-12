(function(){
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const E=window.Engine;
const CENTER={lat:44.0176,lon:1.3550};
const DATASET='gtfs-de-la-societe-de-transport-urbain-du-grand-montauban-semtm';
const FALLBACK_URLS=['https://www.data.gouv.fr/api/1/datasets/r/b3f5eb5a-002b-4394-af78-83ba9da1dace'];
const FEED_KEY='https://mb.local/feed.zip', DATA_CACHE='mb-data';
const REDUCED=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- utilitaires ----------
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ic=(n,s)=>'<svg class="i" aria-hidden="true"'+(s?' style="'+s+'"':'')+'><use href="#i-'+n+'"/></svg>';
function fmt(sec){ const s=((Math.round(sec)%86400)+86400)%86400; return pad(Math.floor(s/3600))+':'+pad(Math.floor(s%3600/60)); }
const mins=sec=>Math.max(1,Math.round(sec/60));
function durStr(sec){ const m=Math.round(sec/60); return m>=60?Math.floor(m/60)+' h '+pad(m%60):m+' min'; }
function distStr(m){ return m<1000?Math.round(m/10)*10+' m':(m/1000).toFixed(1).replace('.',',')+' km'; }
const ymdOfDate=d=>d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate());
const dateOfYmd=y=>new Date(+y.slice(0,4),+y.slice(4,6)-1,+y.slice(6,8));
const fmtYmd=y=>y.slice(6,8)+'/'+y.slice(4,6)+'/'+y.slice(0,4);
const sod=d=>{const x=new Date(d);x.setHours(0,0,0,0);return x;};
const sameDay=(a,b)=>a.toDateString()===b.toDateString();
const nowSecOf=()=>{const n=new Date();return n.getHours()*3600+n.getMinutes()*60+n.getSeconds();};
const FR_D=['dim.','lun.','mar.','mer.','jeu.','ven.','sam.'];
const FR_M=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
function lsGet(k,def){ try{ const v=localStorage.getItem(k); return v==null?def:JSON.parse(v); }catch(e){ return def; } }
function lsSet(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
const isDark=()=>document.documentElement.dataset.theme==='dark';
function once(fn){ let done=false; return (...a)=>{ if(done) return; done=true; return fn(...a); }; }

// couleurs des lignes : texte lisible calculé si le flux n'en fournit pas (ou s'il est illisible)
const PALETTE=['#c8472b','#1f7a8c','#2a9d8f','#b8760f','#7b4fa3','#3d8b37','#c23a58','#335c81','#a4661f','#0f8b8d'];
function lum(hex){ const n=parseInt(hex.slice(1),16), f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4);}; return .2126*f(n>>16&255)+.7152*f(n>>8&255)+.0722*f(n&255); }
const contrast=(a,b)=>{ const x=lum(a),y=lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
function routeColor(r){ if(r.color) return r.color; let h=0; for(const c of (r.short||'?')) h=(h*31+c.charCodeAt(0))>>>0; return PALETTE[h%PALETTE.length]; }
function routeInk(r){ const c=routeColor(r); if(r.text&&contrast(c,r.text)>=3) return r.text; return contrast(c,'#ffffff')>=contrast(c,'#16131c')?'#ffffff':'#16131c'; }
const badge=r=>'<span class="line" style="--c:'+routeColor(r)+';--ct:'+routeInk(r)+'">'+esc(r.short)+'</span>';

// ---------- état ----------
let D=null;                       // résumé du réseau chargé (arrêts, groupes, lignes, validité)
const sel={from:null,to:null};
const when={dt:new Date(),mode:'depart',auto:true,touched:Date.now()};
let ENGINE_READY=false, REG=null;

// ---------- calcul : Web Worker (repli : fil principal) ----------
const Eng=(function(){
  let worker=null, local=null, seq=0; const pending=new Map();
  function useLocal(){
    if(!local) local=E.makeService();
    worker=null;
    for(const [id,p] of [...pending]){ pending.delete(id); run(p.op,p.args).then(p.res,p.rej); }
  }
  function startWorker(){
    if(typeof Worker==='undefined'||typeof Blob==='undefined'||typeof URL==='undefined'||!URL.createObjectURL) return useLocal();
    try{
      const code=document.getElementById('engine').textContent+
        '\n;const __s=Engine.makeService();self.onmessage=async e=>{const m=e.data;try{const r=await __s.call(m.op,m.args);self.postMessage({id:m.id,ok:true,r});}catch(x){self.postMessage({id:m.id,ok:false,e:String(x&&x.message||x)});}};';
      worker=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})));
      worker.onmessage=e=>{ const m=e.data, p=pending.get(m.id); if(!p) return; pending.delete(m.id); m.ok?p.res(m.r):p.rej(new Error(m.e)); };
      worker.onerror=ev=>{ if(ev&&ev.preventDefault) ev.preventDefault(); try{ worker.terminate(); }catch(x){} useLocal(); };
    }catch(e){ useLocal(); }
  }
  function run(op,args){ return new Promise((res,rej)=>{ try{ Promise.resolve(local.call(op,args)).then(res,rej); }catch(e){ rej(e); } }); }
  startWorker();
  return { call(op,...args){
    if(!worker) return run(op,args);
    return new Promise((res,rej)=>{ const id=++seq; pending.set(id,{res,rej,op,args}); worker.postMessage({id,op,args}); });
  }, get isWorker(){ return !!worker; } };
})();

// ---------- toasts ----------
function toast(html,opts){
  opts=opts||{}; const box=$('#toasts'), t=document.createElement('div'); t.className='toast';
  t.innerHTML='<span>'+html+'</span>'+(opts.action?'<button type="button" data-a="go">'+esc(opts.action)+'</button>':'')+(opts.sticky?'<button type="button" class="x" data-a="x" aria-label="Fermer">'+ic('x','width:16px;height:16px')+'</button>':'');
  const close=()=>{ if(!t.parentNode) return; t.classList.add('out'); setTimeout(()=>t.remove(),260); };
  t.addEventListener('click',e=>{ const a=e.target.closest('[data-a]'); if(!a) return; if(a.dataset.a==='go'&&opts.onAction) opts.onAction(close); else close(); });
  box.appendChild(t); if(!opts.sticky) setTimeout(close,opts.ms||3800);
  return close;
}

// ---------- bandeaux d'information ----------
const notes=new Map();
function setNote(key,kind,html,icon){
  if(!html) notes.delete(key); else notes.set(key,{kind,html,icon:icon||(kind==='err'||kind==='warn'?'alert':'info')});
  $('#banner').innerHTML=[...notes.entries()].map(([k,n])=>'<div class="notice '+n.kind+'" data-n="'+k+'">'+ic(n.icon)+'<div class="body">'+n.html+'</div></div>').join('');
}

// ---------- thème (modes : auto, clair, sombre, nuit auto) et couleur ----------
const TH=window.MBT||{ACC:{},apply:()=>{},mode:'auto',acc:'rose'};
function setStore(k,v){ try{ localStorage.setItem(k,v); }catch(e){} }
function syncThemeUi(){
  $('#theme-ic').innerHTML='<use href="#i-'+(isDark()?'sun':'moon')+'"/>';
  $$('#themeseg button').forEach(b=>b.setAttribute('aria-checked',b.dataset.th===TH.mode));
  $$('#accseg button').forEach(b=>b.setAttribute('aria-checked',b.dataset.acc===TH.acc));
}
function applyTheme(){ TH.apply(TH.mode,TH.acc); syncThemeUi(); resetMaps(); }
$('#theme').onclick=()=>{ TH.mode=isDark()?'light':'dark'; setStore('mb_theme',TH.mode); applyTheme(); };
$('#themeseg').addEventListener('click',e=>{ const b=e.target.closest('[data-th]'); if(!b) return; TH.mode=b.dataset.th; setStore('mb_theme',TH.mode); applyTheme(); });
$('#accseg').addEventListener('click',e=>{ const b=e.target.closest('[data-acc]'); if(!b) return; TH.acc=b.dataset.acc; setStore('mb_accent',TH.acc); applyTheme(); });
try{ matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{ if(TH.mode==='auto') applyTheme(); }); }catch(e){}
setInterval(()=>{ if(TH.mode==='night'){ const was=isDark(); TH.apply(TH.mode,TH.acc); if(was!==isDark()){ syncThemeUi(); resetMaps(); } } },300000);
syncThemeUi();

// ---------- en-tête qui prend une ombre au défilement ----------
let ticking=false;
addEventListener('scroll',()=>{ if(ticking) return; ticking=true; requestAnimationFrame(()=>{ $('#appbar').classList.toggle('stuck',scrollY>4); ticking=false; }); },{passive:true});

// ---------- onglets et navigation (l'adresse # fait foi : retour arrière et liens directs fonctionnent) ----------
const TABS=['route','lines','stops','info'], HASH={route:'itineraire',lines:'lignes',stops:'arrets',info:'infos'};
let curTab='route', pushedDetail=false;
function showTab(t){
  if(!TABS.includes(t)) t='route';
  const prev=curTab; curTab=t;
  TABS.forEach(k=>{ const on=k===t; $('#v-'+k).hidden=!on; const b=$('#tab-'+k); b.setAttribute('aria-selected',on); b.tabIndex=on?0:-1; });
  $('#ind').style.transform='translateX('+(TABS.indexOf(t)*100)+'%)';
  closeSheet(true);
  if(t==='lines') renderLineList();
  if(t==='stops'){ renderStopList(); if(SS.group) startStopTimer(); } else stopStopTimer();
  if(prev!==t) window.scrollTo({top:0,behavior:'auto'});
}
function parseHash(){
  const [t,...r]=location.hash.slice(1).split('/'); let arg=null;
  if(r.length){ try{ arg=decodeURIComponent(r.join('/')); }catch(e){ arg=null; } }
  return {tab:TABS.find(k=>HASH[k]===t)||'route',arg};
}
function render(){
  const {tab,arg}=parseHash(); showTab(tab);
  if(tab==='lines'){ if(arg){ if(D&&LS.route!==arg) openLine(arg); } else if(LS.route) closeLine(); }
  if(tab==='stops'){ if(arg){ if(D&&(!SS.group||SS.group.key!==arg)) openStop(arg); } else if(SS.group) closeStop(); }
}
function navTo(tab,arg,replace){
  const h='#'+HASH[tab]+(arg?'/'+encodeURIComponent(arg):'');
  if(location.hash===h){ render(); return; }
  if(replace){ try{ history.replaceState(null,'',h); }catch(e){} render(); return; }
  if(arg) pushedDetail=true;
  location.hash=h;                                    // déclenche « hashchange » -> render()
}
function navBack(tab){ if(pushedDetail&&history.length>1){ pushedDetail=false; history.back(); } else navTo(tab,null,true); }
$('#tabs').addEventListener('click',e=>{ const b=e.target.closest('[data-t]'); if(b) navTo(b.dataset.t); });
$('#tabs').addEventListener('keydown',e=>{
  const i=TABS.indexOf(curTab); let n=-1;
  const N=TABS.length; if(e.key==='ArrowRight') n=(i+1)%N; else if(e.key==='ArrowLeft') n=(i+N-1)%N; else if(e.key==='Home') n=0; else if(e.key==='End') n=N-1;
  if(n>=0){ e.preventDefault(); navTo(TABS[n]); $('#tab-'+TABS[n]).focus(); }
});
addEventListener('hashchange',()=>{ if(!handleHash()) render(); });

// =====================================================================
//  QUAND : jour + heure (fenêtre en bas d'écran)
// =====================================================================
function whenHTML(){
  const d=when.dt, diff=Math.round((sod(d)-sod(new Date()))/86400000);
  const day=diff===0?"Aujourd'hui":diff===1?'Demain':FR_D[d.getDay()]+' '+d.getDate()+' '+FR_M[d.getMonth()];
  return esc(day)+' <span>·</span> '+pad(d.getHours())+':'+pad(d.getMinutes());
}
function syncWhen(animate){
  const el=$('#whenlabel'), h=whenHTML();
  if(el.innerHTML!==h){ el.innerHTML=h; if(animate&&!REDUCED){ el.classList.remove('flip'); void el.offsetWidth; el.classList.add('flip'); } }
  checkRange();
}
function setWhen(dt,user){ when.dt=dt; if(user){ when.auto=false; } when.touched=Date.now(); syncWhen(true); }
$('#mode').addEventListener('click',e=>{
  const b=e.target.closest('[data-m]'); if(!b) return; when.mode=b.dataset.m; $('#mode').dataset.v=when.mode;
  $$('#mode [data-m]').forEach(x=>x.setAttribute('aria-checked',x===b));
});
function checkRange(){
  if(!D){ setNote('range'); return; }
  const y=ymdOfDate(when.dt);
  if(y<D.validFrom||y>D.validTo) setNote('range','warn','Cette date est hors de la période couverte par les horaires du réseau ('+fmtYmd(D.validFrom)+' → '+fmtYmd(D.validTo)+') : aucun bus ne sera trouvé.');
  else setNote('range');
}
function dayChips(box,current,onPick,opts){
  opts=opts||{}; box.innerHTML=''; const today=sod(new Date()), list=[];
  for(let i=0;i<7;i++){ const d=new Date(today); d.setDate(d.getDate()+i); list.push(d); }
  const inList=list.some(d=>sameDay(d,current)); if(!inList) list.push(sod(current));
  list.forEach(d=>{
    const diff=Math.round((d-today)/86400000), b=document.createElement('button');
    b.type='button'; b.className='day'; b.setAttribute('aria-pressed',sameDay(d,current));
    b.innerHTML='<small>'+(diff===0?'Auj.':diff===1?'Dem.':FR_D[d.getDay()])+'</small><b>'+d.getDate()+'</b><small>'+FR_M[d.getMonth()]+'</small>';
    b.onclick=()=>onPick(d); box.appendChild(b);
  });
  const o=document.createElement('label'); o.className='day other';
  o.innerHTML=ic('cal','width:22px;height:22px')+'<small>Autre</small><input type="date" aria-label="Choisir une autre date">';
  const inp=o.querySelector('input'); inp.min=ymdIso(today); if(D&&D.validTo) inp.max=ymdIso(dateOfYmd(D.validTo));
  inp.value=ymdIso(current); inp.onchange=()=>{ if(inp.value){ const [Y,M,Dd]=inp.value.split('-'); onPick(new Date(+Y,+M-1,+Dd)); } };
  box.appendChild(o);
  const on=box.querySelector('[aria-pressed=true]');
  if(on&&box.scrollTo){ const left=on.getBoundingClientRect().left-box.getBoundingClientRect().left+box.scrollLeft; box.scrollTo({left:Math.max(0,left-24),behavior:'auto'}); }
}
const ymdIso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());

// --- fenêtre modale générique ---
let sheet=null;
function openSheet(html,onReady){
  closeSheet(true);
  const trigger=document.activeElement;
  const scrim=document.createElement('div'); scrim.className='scrim';
  const el=document.createElement('div'); el.className='sheet'; el.setAttribute('role','dialog'); el.setAttribute('aria-modal','true'); el.setAttribute('aria-labelledby','sheet-t');
  el.innerHTML='<div class="grab"></div>'+html;
  document.body.append(scrim,el);
  ['main','.tabbar','.appbar','footer'].forEach(s=>{ const n=$(s); if(n) n.inert=true; });
  sheet={el,scrim,trigger};
  requestAnimationFrame(()=>{ scrim.classList.add('open'); el.classList.add('open'); });
  scrim.addEventListener('click',()=>closeSheet());
  el.addEventListener('keydown',e=>{
    if(e.key==='Escape'){ e.stopPropagation(); closeSheet(); }
    else if(e.key==='Tab'){ const f=[...el.querySelectorAll('button,input,[tabindex="0"]')].filter(x=>!x.disabled&&x.tabIndex>=0&&x.offsetParent!==null); if(!f.length) return; const a=f[0], z=f[f.length-1];
      if(e.shiftKey&&document.activeElement===a){ e.preventDefault(); z.focus(); } else if(!e.shiftKey&&document.activeElement===z){ e.preventDefault(); a.focus(); } }
  });
  // glisser vers le bas pour fermer
  let y0=null,dy=0;
  el.querySelector('.grab').addEventListener('pointerdown',e=>{ y0=e.clientY; dy=0; el.style.transition='none'; e.target.setPointerCapture(e.pointerId); });
  el.querySelector('.grab').addEventListener('pointermove',e=>{ if(y0===null) return; dy=Math.max(0,e.clientY-y0); el.style.transform='translateY('+dy+'px)'; });
  const end=()=>{ if(y0===null) return; y0=null; el.style.transition=''; el.style.transform=''; if(dy>90) closeSheet(); };
  el.querySelector('.grab').addEventListener('pointerup',end); el.querySelector('.grab').addEventListener('pointercancel',end);
  if(onReady) onReady(el);
  setTimeout(()=>{ const f=el.querySelector('[data-focus]')||el.querySelector('button'); if(f) f.focus({preventScroll:true}); },60);
  return el;
}
function closeSheet(instant){
  if(!sheet) return; const {el,scrim,trigger}=sheet; sheet=null;
  ['main','.tabbar','.appbar','footer'].forEach(s=>{ const n=$(s); if(n) n.inert=false; });
  const done=()=>{ el.remove(); scrim.remove(); };
  if(instant||REDUCED) done(); else { scrim.classList.remove('open'); el.classList.remove('open'); setTimeout(done,320); }
  if(trigger&&trigger.focus&&document.contains(trigger)) trigger.focus({preventScroll:true});
}
addEventListener('keydown',e=>{ if(e.key==='Escape'&&sheet) closeSheet(); });

function wheel(el,count,get,set){
  const H=44; let lock=0, cur=-1;
  el.innerHTML=Array.from({length:count},(_,i)=>'<button type="button" tabindex="-1" aria-hidden="true" data-i="'+i+'">'+pad(i)+'</button>').join('');
  const mark=i=>{ if(cur>=0&&el.children[cur]) el.children[cur].setAttribute('aria-selected','false'); cur=i; if(el.children[i]) el.children[i].setAttribute('aria-selected','true'); el.setAttribute('aria-valuenow',i); el.setAttribute('aria-valuetext',pad(i)); };
  const go=(i,smooth)=>{ i=Math.max(0,Math.min(count-1,i)); mark(i); lock=Date.now()+(smooth?500:80); el.scrollTo({top:i*H,behavior:smooth&&!REDUCED?'smooth':'auto'}); };
  el.addEventListener('scroll',()=>{ if(Date.now()<lock) return; const i=Math.max(0,Math.min(count-1,Math.round(el.scrollTop/H))); if(i!==cur){ mark(i); set(i); } },{passive:true});
  el.addEventListener('click',e=>{ const b=e.target.closest('[data-i]'); if(!b) return; const i=+b.dataset.i; go(i,true); set(i); });
  el.addEventListener('keydown',e=>{ const k={ArrowUp:-1,ArrowDown:1,PageUp:-5,PageDown:5}[e.key]; if(!k) return; e.preventDefault(); const i=Math.max(0,Math.min(count-1,cur+k)); go(i,true); set(i); });
  go(get(),false);
  return {go};
}
$('#whenbtn').onclick=()=>{
  const d=when.dt;
  openSheet('<div class="sh"><h2 id="sheet-t">Quand ?</h2><button class="btn pri" type="button" data-ok data-focus>Terminé</button></div>'
    +'<div class="days" id="sdays" role="group" aria-label="Jour"></div>'
    +'<div class="wheels"><div class="wheel" id="w-h" role="spinbutton" tabindex="0" aria-label="Heure" aria-valuemin="0" aria-valuemax="23"></div><span class="sep" aria-hidden="true">:</span><div class="wheel" id="w-m" role="spinbutton" tabindex="0" aria-label="Minutes" aria-valuemin="0" aria-valuemax="59"></div></div>'
    +'<div class="quick"><button class="chip now" type="button" data-q="now">Maintenant</button><button class="chip" type="button" data-q="+30">Dans 30 min</button><button class="chip" type="button" data-q="+60">Dans 1 h</button><button class="chip" type="button" data-q="07:30">7 h 30</button><button class="chip" type="button" data-q="12:00">Midi</button><button class="chip" type="button" data-q="18:00">18 h</button></div>',
  el=>{
    let wh,wm;
    const days=()=>dayChips(el.querySelector('#sdays'),when.dt,dd=>{ const t=when.dt; setWhen(new Date(dd.getFullYear(),dd.getMonth(),dd.getDate(),t.getHours(),t.getMinutes()),true); days(); });
    days();
    wh=wheel(el.querySelector('#w-h'),24,()=>when.dt.getHours(),h=>{ const t=when.dt; setWhen(new Date(t.getFullYear(),t.getMonth(),t.getDate(),h,t.getMinutes()),true); });
    wm=wheel(el.querySelector('#w-m'),60,()=>when.dt.getMinutes(),m=>{ const t=when.dt; setWhen(new Date(t.getFullYear(),t.getMonth(),t.getDate(),t.getHours(),m),true); });
    el.querySelector('[data-ok]').onclick=()=>closeSheet();
    el.querySelector('.quick').onclick=e=>{
      const b=e.target.closest('[data-q]'); if(!b) return; const q=b.dataset.q, t=when.dt; let n;
      if(q==='now') n=new Date(); else if(q[0]==='+') n=new Date(Date.now()+(+q)*60000); else { const [h,m]=q.split(':'); n=new Date(t.getFullYear(),t.getMonth(),t.getDate(),+h,+m); }
      setWhen(n,q!=='now'); if(q==='now') when.auto=true; wh.go(n.getHours(),true); wm.go(n.getMinutes(),true); days();
    };
  });
};

// =====================================================================
//  HORAIRES (GTFS) : cache local + mise à jour en arrière-plan
// =====================================================================
const hasCache=typeof caches!=='undefined';
async function cacheRead(){ if(!hasCache) return null; try{ const c=await caches.open(DATA_CACHE), r=await c.match(FEED_KEY); return r?await r.arrayBuffer():null; }catch(e){ return null; } }
async function cacheWrite(buf){ if(!hasCache) return; try{ const c=await caches.open(DATA_CACHE); await c.put(FEED_KEY,new Response(buf,{headers:{'content-type':'application/zip'}})); }catch(e){} }
async function cacheDelete(){ if(!hasCache) return; try{ await caches.delete(DATA_CACHE); }catch(e){} lsSet('mb_feed',null); }
async function fetchTimeout(url,ms,opts){ const c=new AbortController(), t=setTimeout(()=>c.abort(),ms); try{ return await fetch(url,Object.assign({signal:c.signal},opts)); } finally{ clearTimeout(t); } }
async function fetchZip(url){
  const r=await fetchTimeout(url,150000); if(!r.ok) throw new Error('HTTP '+r.status);
  const b=await r.arrayBuffer(); const u=new Uint8Array(b,0,2);
  if(b.byteLength<100||u[0]!==0x50||u[1]!==0x4b) throw new Error('Le fichier téléchargé n\'est pas un ZIP');
  return b;
}
async function candidates(){
  const out=[];
  try{
    const r=await fetchTimeout('https://www.data.gouv.fr/api/1/datasets/'+DATASET+'/',9000); if(!r.ok) throw new Error(r.status);
    const j=await r.json();
    const res=(j.resources||[]).filter(x=>/gtfs/i.test((x.format||'')+(x.title||''))&&!/\brt\b|realtime|temps[ -]?r[ée]el/i.test((x.format||'')+' '+(x.title||''))||/\.zip(\?|$)/i.test(x.url||'')).sort((a,b)=>String(b.last_modified).localeCompare(String(a.last_modified)));
    for(const x of res){ const v=String(x.last_modified||'')+'|'+((x.checksum&&x.checksum.value)||''); if(x.latest) out.push({url:x.latest,v}); if(x.url) out.push({url:x.url,v}); }
  }catch(e){}
  for(const u of FALLBACK_URLS) out.push({url:u,v:''});
  return out;
}
function setDataline(){
  const el=$('#dataline'); let h;
  if(!D) h='<span class="dot-ok load"></span>'+esc(loadMsg||'Chargement des horaires…');
  else {
    const today=ymdOfDate(new Date()), expired=today>D.validTo, soon=!expired&&dateOfYmd(D.validTo)-sod(new Date())<5*86400000;
    h='<span class="dot-ok'+(expired?' warn':'')+'"></span>'+(navigator.onLine===false?'Hors ligne · ':'')+esc(D.groups.length+' arrêts · horaires du '+fmtYmd(D.validFrom)+' au '+fmtYmd(D.validTo)+(refreshing?' · mise à jour…':''));
    setNote('expired',expired||soon?'warn':'',expired?'Les horaires enregistrés sont <b>périmés</b> (fin le '+fmtYmd(D.validTo)+'). Reconnecte-toi à internet pour récupérer les nouveaux horaires.':soon?'Les horaires du réseau se terminent le <b>'+fmtYmd(D.validTo)+'</b>.':'');
  }
  el.innerHTML=h;
}
let loadMsg='Chargement des horaires…', refreshing=false;
function setLoading(msg){ loadMsg=msg; $('#loadline').classList.add('on'); if(!D){ $('#gotxt').textContent=msg; } setDataline(); }
function setIdle(){ $('#loadline').classList.remove('on'); setDataline(); }

async function initFeed(buf,opts){
  setLoading('Analyse du réseau…'); await sleep(20);
  const sum=await Eng.call('load',buf);
  const first=!D; D=sum; ENGINE_READY=true;
  rebindSelection(); setIdle();
  $('#go').disabled=false; $('#gotxt').textContent='Rechercher';
  checkRange(); renderLineList(); renderStopList();
  setNote('load');
  renderFavs(); renderMyLines();
  if(first){ render(); if(!handleHash()){ try{ if(navigator.permissions) navigator.permissions.query({name:'geolocation'}).then(r=>{ if(r.state==='granted') nearby(true); }).catch(()=>{}); }catch(e){} } }
  else {
    if(NEAR.pos) nearbyRender();   // horaires remplacés : les fiches ouvertes sont rechargées (les numéros d'arrêts ont pu changer)
    if(LS.route){ const id=LS.route; closeLine(); if(D.lines.some(l=>l.id===id)) openLine(id); else navTo('lines',null,true); }
    if(SS.group){ const k=SS.group.key; closeStop(); if(D.groups.some(g=>g.key===k)) openStop(k); else navTo('stops',null,true); }
  }
  return first;
}
function showLoadError(err){
  let framed=false; try{ framed=window.self!==window.top; }catch(e){ framed=true; }
  setIdle(); $('#loadline').classList.remove('on'); $('#gotxt').textContent='Horaires indisponibles';
  setNote('load','err',
    '<b>Impossible de charger les horaires.</b><br>'+(navigator.onLine===false?'Tu es hors ligne. ':'')+(framed?'Cette page est ouverte dans un aperçu qui bloque les connexions : ouvre-la directement dans ton navigateur. ':'')+
    '<div class="row"><button class="btn pri sm" type="button" data-act="retry">'+ic('refresh','width:17px;height:17px')+'Réessayer</button></div>'+
    '<div style="margin-top:10px;font-size:13.5px">Ou télécharge le fichier GTFS sur <a href="https://transport.data.gouv.fr/datasets/'+DATASET+'" target="_blank" rel="noopener">transport.data.gouv.fr</a> puis charge-le ici :<br><input type="file" id="file" accept=".zip,application/zip" style="margin-top:6px"></div>');
}
$('#banner').addEventListener('click',e=>{ if(e.target.closest('[data-act=retry]')){ setNote('load'); boot(); } });
$('#banner').addEventListener('change',async e=>{
  if(e.target.id!=='file'||!e.target.files[0]) return;
  try{ await initFeed(await e.target.files[0].arrayBuffer()); toast('Horaires chargés depuis le fichier'); }catch(err){ showLoadError(err); setNote('load','err','Fichier invalide : '+esc(err.message)); }
});
async function refreshFeed(){
  refreshing=!!D; if(D) setDataline();
  try{
    if(D&&navigator.onLine===false) return;
    const list=await candidates(), meta=lsGet('mb_feed',null);
    if(D&&meta&&meta.v&&list[0]&&list[0].v&&meta.v===list[0].v){ lsSet('mb_feed',Object.assign({},meta,{checked:Date.now()})); return; }
    let lastErr=null;
    for(const c of list){
      try{
        if(!D) setLoading('Téléchargement des horaires…');
        const buf=await fetchZip(c.url);
        const had=!!D; await initFeed(buf); await cacheWrite(buf); lsSet('mb_feed',{src:c.url,v:c.v,at:Date.now(),checked:Date.now()});
        if(had) toast('Horaires du réseau mis à jour');
        return;
      }catch(e){ lastErr=e; }
    }
    if(!D) showLoadError(lastErr);
  } finally { refreshing=false; if(D) setDataline(); }
}
async function boot(){
  setLoading('Chargement des horaires…');
  const cached=await cacheRead();
  if(cached){ try{ await initFeed(cached); }catch(e){ await cacheDelete(); } }
  if(D){ refreshFeed(); } else await refreshFeed();
}

// après une mise à jour des horaires, les arrêts choisis sont retrouvés par leur nom (les indices changent)
function rebindSelection(){
  for(const k of ['from','to']){
    const s=sel[k]; if(!s||s.type!=='stop'||!D) continue;
    const g=D.groups.find(x=>x.key===s.key); if(g) sel[k]=stopItem(g); else { sel[k]=null; $('#'+k).value=''; syncField(k); }
  }
}

// =====================================================================
//  RECHERCHE DE LIEUX
// =====================================================================
const DEADLINE=8000, CACHE=new Map();
async function jfetch(url,signal){
  const ctl=new AbortController(); const to=setTimeout(()=>ctl.abort(),DEADLINE);
  const onAbort=()=>ctl.abort(); if(signal){ if(signal.aborted) ctl.abort(); signal.addEventListener('abort',onAbort); }
  try{ const r=await fetch(url,{signal:ctl.signal}); if(!r.ok) throw new Error('HTTP '+r.status); return await r.json(); }
  finally{ clearTimeout(to); if(signal) signal.removeEventListener('abort',onAbort); }
}
const near=(lat,lon)=>E.distM(lat,lon,CENTER.lat,CENTER.lon)<30000;
// Géoplateforme (successeur de api-adresse.data.gouv.fr) puis ancienne adresse en secours
const GEO=['https://data.geopf.fr/geocodage/search/','https://api-adresse.data.gouv.fr/search/']; let geoIdx=0;
async function banSearch(q,signal){
  let last=null;
  for(let k=0;k<GEO.length;k++){
    const i=(geoIdx+k)%GEO.length;
    try{
      const j=await jfetch(GEO[i]+'?q='+encodeURIComponent(q)+'&limit=5&autocomplete=1&lat='+CENTER.lat+'&lon='+CENTER.lon,signal); geoIdx=i;
      return (j.features||[]).filter(f=>f.geometry&&f.geometry.coordinates).map(f=>({type:'addr',label:f.properties.name||f.properties.label,sub:((f.properties.postcode||'')+' '+(f.properties.city||'')).trim(),lon:f.geometry.coordinates[0],lat:f.geometry.coordinates[1]})).filter(a=>near(a.lat,a.lon));
    }catch(e){ if(e.name==='AbortError'&&signal&&signal.aborted) throw e; last=e; }
  }
  throw last||new Error('geocoder');
}
const POI_ICONS={railway:'stop'};
async function poiSearch(q,signal){
  const j=await jfetch('https://photon.komoot.io/api/?q='+encodeURIComponent(q)+'&limit=8&lang=fr&lat='+CENTER.lat+'&lon='+CENTER.lon+'&bbox=1.15,43.9,1.6,44.15',signal);
  const out=[];
  for(const f of (j.features||[])){
    const p=f.properties||{}; if(!p.name) continue;
    if(['highway','place','boundary','landuse','natural','waterway'].includes(p.osm_key)) continue;
    const [lon,lat]=f.geometry.coordinates; if(!near(lat,lon)) continue;
    out.push({type:'poi',icon:POI_ICONS[p.osm_key]||'building',label:p.name,sub:[p.street&&((p.housenumber?p.housenumber+' ':'')+p.street),p.city].filter(Boolean).join(', '),lat,lon});
  }
  return out;
}
const stopItem=g=>({type:'stop',key:g.key,label:g.name,sub:'Arrêt de bus · '+g.ids.length+' quai'+(g.ids.length>1?'x':''),lat:g.lat,lon:g.lon,ids:g.ids});
function stopItems(q,n){ return D?E.searchStops(D,q,n||3).map(stopItem):[]; }
function hl(text,q){
  const ns=[...text].map(c=>c.normalize('NFD')[0].toLowerCase()).join('');
  const toks=E.norm(q).split(' ').filter(Boolean); const mark=new Array(text.length).fill(false);
  for(const t of toks){ let i=ns.indexOf(t); while(i>=0){ for(let k=0;k<t.length;k++) mark[i+k]=true; i=ns.indexOf(t,i+t.length); } }
  let out='',open=false; const ch=[...text];
  ch.forEach((c,i)=>{ if(mark[i]&&!open){out+='<mark>';open=true;} if(!mark[i]&&open){out+='</mark>';open=false;} out+=esc(c); });
  return out+(open?'</mark>':'');
}
// historique & favoris : les arrêts sont mémorisés par leur nom normalisé (stable d'une version des horaires à l'autre)
const recents=()=>lsGet('mb_recent2',[]);
function pushRecent(it){ if(it.type==='gps') return; const l=recents().filter(r=>r.label!==it.label); l.unshift({type:it.type==='stop'?'stop':'place',label:it.label,sub:it.sub,lat:it.lat,lon:it.lon,key:it.key}); lsSet('mb_recent2',l.slice(0,6)); }
function recentItems(){
  return recents().map(r=>{ if(r.type==='stop'){ const g=D&&D.groups.find(x=>x.key===r.key); return g?Object.assign(stopItem(g),{recent:true}):null; } return {type:'poi',recent:true,icon:'pin',label:r.label,sub:r.sub,lat:r.lat,lon:r.lon}; }).filter(Boolean);
}
const favKeys=()=>lsGet('mb_fav2',[]);

function syncField(key){ const f=$('#fw-'+key); f.classList.toggle('has',!!$('#'+key).value); }
let sugSeq=0;
function attachSuggest(key,opts){
  opts=opts||{}; const input=$('#'+key), list=$('#sug-'+key), wrap=$('#fw-'+key);
  let items=[],active=-1,seq=0,timer,ctl=null,q='';
  const idOf=i=>'sug-'+key+'-'+i;
  function setOpen(o){ list.hidden=!o; input.setAttribute('aria-expanded',o); if(!o) input.removeAttribute('aria-activedescendant'); }
  function render(note){
    let html='',last='';
    const secName={recent:'Récents',stop:'Arrêts de bus',addr:'Adresses',poi:'Lieux',gps:''};
    items.forEach((it,idx)=>{
      const sec=it.recent?'Récents':secName[it.type]||'';
      if(sec&&sec!==last){ html+='<li class="sec" role="presentation">'+sec+'</li>'; last=sec; }
      const icon=it.type==='gps'?'locate':it.recent?'history':it.type==='stop'?'stop':it.type==='poi'?it.icon:'home';
      const col=it.type==='stop'?'var(--brand-ink)':it.type==='gps'?'var(--ok)':it.type==='poi'?'#b8760f':'#1f7a8c';
      html+='<li class="it'+(idx===active?' on':'')+'" role="option" id="'+idOf(idx)+'" aria-selected="'+(idx===active)+'" data-idx="'+idx+'"><span class="ic" style="--c:'+col+'">'+ic(icon)+'</span><span class="lb"><b>'+(q&&it.type!=='gps'&&!it.recent?hl(it.label,q):esc(it.label))+'</b>'+(it.sub?'<small>'+esc(it.sub)+'</small>':'')+'</span></li>';
    });
    if(note) html+='<li class="empty" role="presentation">'+esc(note)+'</li>';
    list.innerHTML=html; setOpen(!!items.length||!!note);
    if(active>=0) input.setAttribute('aria-activedescendant',idOf(active));
  }
  function pick(it){
    if(it.type==='gps'){ useGps(); return; }
    sel[key]=it; input.value=it.label; syncField(key); setOpen(false); pushRecent(it);
    if(opts.next&&!$('#'+opts.next).value) setTimeout(()=>$('#'+opts.next).focus(),60);
  }
  function setActive(n){
    const its=[...list.querySelectorAll('li.it')]; if(!its.length) return;
    active=(n+its.length)%its.length; its.forEach((l,i)=>{ l.classList.toggle('on',i===active); l.setAttribute('aria-selected',i===active); });
    its[active].scrollIntoView({block:'nearest'}); input.setAttribute('aria-activedescendant',its[active].id);
  }
  function showDefaults(){
    q=''; items=[];
    if(opts.gps) items.push({type:'gps',label:'Ma position actuelle',sub:'Utiliser la géolocalisation'});
    items.push(...recentItems().slice(0,5)); active=-1; render();
  }
  async function query(){
    const my=++seq; if(ctl) ctl.abort(); ctl=new AbortController();
    const stops=stopItems(q,3); items=stops; active=stops.length?0:-1; render();
    wrap.classList.add('loading');
    let addr=[],poi=[],done=0,fails=0;
    const wantPoi=!/^\d|\b(rue|avenue|av|boulevard|bd|chemin|impasse|route|place|allee|quai|cours|faubourg)\b/i.test(E.norm(q));
    const total=wantPoi?2:1;
    const upd=()=>{
      if(my!==seq) return;
      const seen=new Set(stops.map(s=>E.norm(s.label)));
      const poiF=poi.filter(x=>{const k=E.norm(x.label); if(seen.has(k)) return false; seen.add(k); return true;}).slice(0,3);
      items=[...stops,...addr.slice(0,5),...poiF];
      if(active<0&&items.length) active=0;
      const fin=done>=total; if(fin) wrap.classList.remove('loading');
      render(fin&&!items.length?(fails>=total?'Suggestions d\'adresses indisponibles (connexion ?). Tu peux taper un nom d\'arrêt.':'Rien trouvé pour « '+q+' » autour de Montauban.'):null);
    };
    const cached=CACHE.get(q);
    if(cached){ addr=cached.addr; poi=cached.poi; done=total; upd(); return; }
    const fin=()=>{ if(my!==seq) return; done++; upd(); if(done>=total&&!fails) CACHE.set(q,{addr,poi}); };
    banSearch(q,ctl.signal).then(v=>{addr=v;},e=>{ if(e.name!=='AbortError') fails++; }).then(fin);
    if(wantPoi) poiSearch(q,ctl.signal).then(v=>{poi=v;},e=>{ if(e.name!=='AbortError') fails++; }).then(fin);
  }
  input.addEventListener('focus',()=>{ if(!input.value.trim()) showDefaults(); });
  input.addEventListener('input',()=>{
    sel[key]=null; clearTimeout(timer); q=input.value.trim(); syncField(key);
    if(q.length<1){ wrap.classList.remove('loading'); if(ctl) ctl.abort(); showDefaults(); return; }
    if(q.length<2){ setOpen(false); return; }
    timer=setTimeout(query,160);
    items=stopItems(q,3); active=items.length?0:-1; render();
  });
  input.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'){ e.preventDefault(); if(list.hidden){ q?query():showDefaults(); } else setActive(active+1); }
    else if(e.key==='ArrowUp'){ e.preventDefault(); setActive(active-1); }
    else if(e.key==='Enter'){ if(!list.hidden&&active>=0&&items[active]){ e.preventDefault(); pick(items[active]); } else if(opts.enter){ e.preventDefault(); opts.enter(); } }
    else if(e.key==='Escape'&&!list.hidden){ e.stopPropagation(); setOpen(false); }
  });
  input.addEventListener('blur',()=>setTimeout(()=>setOpen(false),170));
  list.addEventListener('mousedown',e=>e.preventDefault());
  list.addEventListener('click',e=>{ const li=e.target.closest('li.it'); if(li&&items[+li.dataset.idx]) pick(items[+li.dataset.idx]); });
  wrap.querySelector('.clr').addEventListener('click',()=>{ input.value=''; sel[key]=null; syncField(key); input.focus(); showDefaults(); });
  return {close:()=>setOpen(false)};
}
attachSuggest('from',{gps:true,next:'to'});
attachSuggest('to',{enter:()=>$('#go').click()});

function useGps(cb){
  const inp=$('#from');
  if(!navigator.geolocation){ toast('Géolocalisation indisponible sur cet appareil'); return; }
  inp.value='Localisation…'; syncField('from'); $('#sug-from').hidden=true;
  navigator.geolocation.getCurrentPosition(p=>{
    sel.from={type:'gps',label:'Ma position',lat:p.coords.latitude,lon:p.coords.longitude}; inp.value='Ma position'; syncField('from');
    if(!near(p.coords.latitude,p.coords.longitude)) toast('Tu es loin de Montauban : les arrêts proches ne seront pas trouvés');
    if(cb) cb(); else if(!$('#to').value) $('#to').focus();
  },err=>{ inp.value=''; syncField('from'); toast(err&&err.code===1?'Position refusée : autorise-la dans les réglages du navigateur':'Position indisponible, saisis une adresse'); },{enableHighAccuracy:true,timeout:9000,maximumAge:30000});
}
$('#geo').onclick=useGps;
$('#swap').onclick=function(){
  const a=$('#from'),b=$('#to'); [a.value,b.value]=[b.value,a.value]; [sel.from,sel.to]=[sel.to,sel.from]; syncField('from'); syncField('to');
  this.classList.toggle('spin');
  if(!REDUCED) ['#fw-from','#fw-to'].forEach(s=>{ const f=$(s); f.classList.remove('sw'); void f.offsetWidth; f.classList.add('sw'); });
};
async function resolve(key){
  if(sel[key]) return sel[key];
  const input=$('#'+key), q=input.value.trim(); if(!q) return null;
  const s=stopItems(q,1)[0]; let a=null;
  try{ a=(await banSearch(q))[0]||(await poiSearch(q))[0]; }catch(e){}
  const first=s&&E.norm(s.label)===E.norm(q)?s:(a||s);
  if(first){ sel[key]=first; input.value=first.label; syncField(key); pushRecent(first); return first; }
  return null;
}

// =====================================================================
//  ITINÉRAIRE
// =====================================================================
const point=it=>{ const p={lat:it.lat,lon:it.lon}; if(it.type==='stop') p.stopIdxs=it.ids; return p; };
const skeleton=()=>{ $('#results').innerHTML='<div class="sk"></div><div class="sk" style="opacity:.7"></div><div class="sk" style="opacity:.45"></div>'; };
let JR=null;
const jkey=j=>j.legs.filter(l=>l.type==='ride').map(l=>l.boardConn).join('-');
function noStopNear(p){
  if(!D||p.stopIdxs) return null;
  let best=Infinity; for(const s of D.stops){ const d=E.distM(p.lat,p.lon,s.lat,s.lon); if(d<best) best=d; }
  return best>E.ACCESS_RADIUS?best:null;
}
$('#go').onclick=async()=>{
  if(!D) return; setNote('search'); $('#hero').hidden=true; $('#herotop').hidden=true; skeleton();
  const btn=$('#go'),tx=$('#gotxt'); btn.disabled=true; btn.classList.add('busy'); tx.textContent='Je cherche…';
  try{
    const a=await resolve('from'), b=await resolve('to');
    if(!a||!b){ $('#results').innerHTML=''; setNote('search','err','Je ne trouve pas '+(!a&&!b?'le départ ni l\'arrivée':!a?'le départ':'l\'arrivée')+'. Essaie une adresse plus précise ou un nom d\'arrêt.'); return; }
    const ymd=ymdOfDate(when.dt);
    if(ymd<D.validFrom||ymd>D.validTo){ $('#results').innerHTML=''; setNote('search','warn','Cette date est hors de la période couverte par les horaires du réseau.'); return; }
    const o=point(a),d=point(b), target=when.dt.getHours()*3600+when.dt.getMinutes()*60, arriveMode=when.mode==='arrive';
    const fo=noStopNear(o), fd=noStopNear(d), far=fo!==null?['Le départ',fo]:fd!==null?['L\'arrivée',fd]:null;
    const t0=performance.now();
    let res=arriveMode?await Eng.call('searchArrive',ymd,o,d,target):(await Eng.call('search',ymd,o,d,target,5)).slice(0,4);
    const spent=performance.now()-t0; if(spent<350) await sleep(350-spent);   // évite un « flash » du squelette
    JR={raw:res,res,a,b,ymd,arriveMode,target,far};
    renderResults();
  }catch(err){
    console.error(err); $('#results').innerHTML=''; setNote('search','err','Le calcul de l\'itinéraire a échoué ('+esc(err.message)+'). Réessaie.');
  } finally { btn.disabled=false; btn.classList.remove('busy'); tx.textContent='Rechercher'; }
};
function tripSummary(j){
  const total=j.arrive-j.leave; let chips='',walkTot=0;
  for(const l of j.legs){ if(l.type==='ride') chips+=l.route.short; else walkTot+=l.sec; }
  return {total,walkTot};
}
function barHTML(j){
  let t=j.leave, h='', i=0;
  for(const l of j.legs){
    if(l.type==='walk'){ h+='<span class="wk" style="flex:'+Math.max(1,l.sec)+' 1 0;--s:'+(i++)+'"></span>'; t+=l.sec; }
    else {
      if(l.dep>t+30) h+='<span class="wt" style="flex:'+Math.round(l.dep-t)+' 1 0;--s:'+(i++)+'"></span>';
      h+='<span class="rd" style="flex:'+Math.max(1,l.arr-l.dep)+' 1 0;--c:'+routeColor(l.route)+';--ct:'+routeInk(l.route)+';--s:'+(i++)+'" title="Ligne '+esc(l.route.short)+'">'+esc(l.route.short)+'</span>'; t=l.arr;
    }
  }
  return '<div class="bar" aria-hidden="true">'+h+'</div>';
}
function journeyHTML(j,idx,flags){
  const {total,walkTot}=tripSummary(j), corr=j.rides-1;
  let tags='';
  if(flags.soon!==null&&flags.soon>=0&&flags.soon<=120) tags+='<span class="tag soon" data-soon>'+(flags.soon<=0?'Maintenant':'Dans '+flags.soon+' min')+'</span>';
  if(flags.best) tags+='<span class="tag best">Arrive en premier</span>';
  let h='<article class="card trip'+(flags.best?' best':'')+'" style="--i:'+(idx%6)+'" data-leave="'+j.leave+'" data-i="'+idx+'"><button class="thead" type="button" aria-expanded="false">'
    +'<div class="tags">'+tags+'</div>'
    +'<div class="tline"><div class="times">'+fmt(j.leave)+(j.leave>=86400?'<small>+1 j</small>':'')+'<span class="ar" aria-hidden="true">→</span>'+fmt(j.arrive)+(j.arrive>=86400?'<small>+1 j</small>':'')+'</div><div class="dur">'+durStr(total)+'</div></div>'
    +barHTML(j)
    +'<div class="meta"><span>'+ic('bus')+(corr>0?corr+' correspondance'+(corr>1?'s':''):'Direct')+'</span><span>'+ic('walk')+mins(walkTot)+' min à pied</span>'+ic('down').replace('class="i"','class="i chev"')+'</div></button>'
    +'<div class="fold"><div><div class="detail">'+timelineHTML(j)+'<div class="tact"><button class="btn sm" type="button" data-act="map">'+ic('map','width:17px;height:17px')+'Voir la carte</button><button class="btn sm" type="button" data-act="share">'+ic('share','width:17px;height:17px')+'Partager</button>'+'<button class="btn sm" type="button" data-act="alarm">'+ic('alarm','width:17px;height:17px')+'Alarme</button>'+(flags.today?'<button class="btn sm" type="button" data-act="follow">'+ic('bell','width:17px;height:17px')+'Suivre</button>':'')+'</div></div></div></div></article>';
  return h;
}
function timelineHTML(j){
  const a=JR.a,b=JR.b, st=i=>D.stops[i].name; let k=0, rows='';
  const legs=j.legs, first=legs[0], last=legs[legs.length-1];
  // point d'arrêt : le trait qui en part prend le style du tronçon suivant (plein coloré ou pointillé pour la marche)
  const pt=(time,name,sub,cls,next,dc)=>{
    const dash=!next||next.type==='walk', c=next&&next.type==='ride'?routeColor(next.route):'var(--muted)';
    return '<li class="st pt'+cls+(dash?' dash':'')+(next?'':' last')+'" style="--k:'+(k++)+';--c:'+c+';--dc:'+dc+'"><div class="tm">'+fmt(time)+'</div><div class="rail"><i></i></div><div class="bd"><b>'+esc(name)+'</b><div class="sub">'+sub+'</div></div></li>';
  };
  const walkSub=l=>l.kind==='transfer'?'Correspondance à pied':l.kind==='access'?'Marche jusqu\'à l\'arrêt':'Marche jusqu\'à ta destination';
  if(first.type==='walk') rows+=pt(j.leave,a.label,'Départ',' origin',first,'var(--ok)');
  legs.forEach((l,li)=>{
    const next=legs[li+1]||null;
    if(l.type==='walk'){
      rows+='<li class="st walk" style="--k:'+(k++)+'"><div class="tm"></div><div class="rail"></div><div class="bd"><div class="sub">'+ic('walk','width:16px;height:16px')+' <b style="color:var(--ink)">'+mins(l.sec)+' min</b>'+(l.dist?' · '+distStr(l.dist):'')+' · '+walkSub(l)+'</div></div></li>';
    } else {
      const c=routeColor(l.route), n=l.stops.length-1, isFirst=li===0, isLast=li===legs.length-1;
      rows+=pt(l.dep,st(l.from),isFirst?'Départ · montée':'Montée',isFirst?' origin':'',l,c);
      const mid=l.stops.slice(1,-1).map((s,m)=>'<li><time>'+fmt(l.times[m+1])+'</time><span>'+esc(st(s))+'</span></li>').join('');
      rows+='<li class="st leg" style="--k:'+(k++)+';--c:'+c+'"><div class="tm"></div><div class="rail"></div><div class="bd"><div class="sub">'+badge(l.route)+'<span>direction <b style="color:var(--ink)">'+esc(l.headsign)+'</b> · '+n+' arrêt'+(n>1?'s':'')+' · '+mins(l.arr-l.dep)+' min</span></div>'
        +(mid?'<details><summary>Voir les arrêts</summary><ol>'+mid+'</ol></details>':'')+'</div></li>';
      rows+=pt(l.arr,st(l.to),isLast?'Arrivée · descente':'Descente',isLast?' dest':'',next,c);
    }
  });
  if(last.type==='walk') rows+=pt(j.arrive,b.label,'Arrivée',' dest',null,'var(--brand)');
  return '<ol class="tl" aria-label="Détail du trajet">'+rows+'</ol>';
}
const OPT=Object.assign({sort:'time',direct:false},lsGet('mb_opt',{}));
const jWalk=j=>j.legs.reduce((t,l)=>t+(l.type==='walk'?l.sec:0),0);
function applyOpts(raw){
  let r=raw.slice(); if(OPT.direct) r=r.filter(j=>j.rides<=1);
  const dur=j=>j.arrive-j.leave;
  if(OPT.sort==='fast') r.sort((x,y)=>dur(x)-dur(y)||x.leave-y.leave);
  else if(OPT.sort==='transfers') r.sort((x,y)=>x.rides-y.rides||x.arrive-y.arrive);
  else if(OPT.sort==='walk') r.sort((x,y)=>jWalk(x)-jWalk(y)||x.arrive-y.arrive);
  return r;
}
function optsHTML(){
  const c=(k,l,i)=>'<button type="button" data-sort="'+k+'" aria-pressed="'+(OPT.sort===k)+'">'+ic(i)+l+'</button>';
  return '<div class="opts" id="opts" role="group" aria-label="Options d\'itinéraire">'+c('time','Horaire','clock')+c('fast','Plus rapide','arrow')+c('transfers','Moins de correspondances','route')+c('walk','Moins de marche','walk')
    +'<button type="button" data-direct="1" aria-pressed="'+OPT.direct+'">'+ic('bus')+'Direct seulement</button></div>';
}
function renderResults(keep){
  const {raw,a,b,ymd,arriveMode,target,far}=JR; const res=JR.res=applyOpts(raw); const out=$('#results'); let html='';
  const crow=E.distM(a.lat,a.lon,b.lat,b.lon), walkS=E.walkSec(crow);
  if(crow<2500){
    const best=res.length?Math.min(...res.map(j=>j.arrive-j.leave)):Infinity;
    html+='<div class="walkhint">'+ic('walk')+'<span>À pied : environ <b>'+durStr(walkS)+'</b> ('+distStr(crow*E.DETOUR)+')'+(walkS<best?' — plus rapide qu\'en bus !':'')+'</span></div>';
  }
  const scroll=()=>{ if(!keep) out.scrollIntoView({behavior:REDUCED?'auto':'smooth',block:'start'}); };
  if(raw.length&&!res.length){
    html+=optsHTML()+'<div class="notice warn">'+ic('alert')+'<div class="body">Aucun trajet <b>direct</b> à cette heure. Désactive « Direct seulement » pour voir les trajets avec correspondance.</div></div>';
    out.innerHTML=html; return;
  }
  if(!res.length){
    let msg='Aucun trajet en bus '+(arriveMode?'pour arriver avant '+fmt(target):'à partir de '+fmt(target))+' ce jour-là.';
    if(far) msg+=' '+far[0]+' est à '+distStr(far[1])+' de l\'arrêt le plus proche (marche maximale : 1 km).';
    else msg+=' Le service est peut-être terminé ou le trajet est trop contraignant.';
    html+='<div class="notice warn">'+ic('alert')+'<div class="body">'+msg+'<div class="row"><button class="btn sm" type="button" data-act="tomorrow">Essayer demain matin</button></div></div></div>';
    out.innerHTML=html; scroll(); return;
  }
  if(!arriveMode&&res.every(j=>j.leave>=86400)) html+='<div class="notice info">'+ic('info')+'<div class="body">Plus aucun bus ce jour-là : les premiers départs sont <b>le lendemain</b>.</div></div>';
  const nowSec=nowSecOf(), today=ymd===ymdOfDate(new Date());
  const bestIdx=res.reduce((bi,j,i)=>j.arrive<res[bi].arrive?i:bi,0);
  if(raw.length>1||OPT.direct) html+=optsHTML();
  res.forEach((j,i)=>{ html+=journeyHTML(j,i,{best:res.length>1&&i===bestIdx,today,soon:(today&&!arriveMode)?Math.round((j.leave-nowSec)/60):null}); });
  if(!arriveMode) html+='<button class="btn more" type="button" data-act="later">'+ic('clock','width:18px;height:18px')+'Départs suivants</button>';
  out.innerHTML=html;
  if(!keep){ const first=out.querySelector('.trip'); if(first) setTimeout(()=>toggleTrip(first,true),380); }
  scroll();
}
function toggleTrip(el,force){
  const open=force===undefined?!el.classList.contains('open'):force;
  el.classList.toggle('open',open); el.querySelector('.thead').setAttribute('aria-expanded',open);
}
$('#results').addEventListener('click',async e=>{
  const o=e.target.closest('#opts button');
  if(o){ if(o.dataset.sort) OPT.sort=o.dataset.sort; if(o.dataset.direct) OPT.direct=!OPT.direct; lsSet('mb_opt',OPT); if(JR) renderResults(true); const nb=$('#opts [aria-pressed=true]'); if(nb) nb.focus({preventScroll:true}); return; }
  const head=e.target.closest('.thead'); if(head){ toggleTrip(head.closest('.trip')); return; }
  const act=e.target.closest('[data-act]'); if(!act) return; const card=act.closest('.trip');
  if(act.dataset.act==='map') showTripMap(card,act);
  else if(act.dataset.act==='share') shareTrip(+card.dataset.i);
  else if(act.dataset.act==='follow') startFollow(+card.dataset.i);
  else if(act.dataset.act==='alarm') openAlarm(+card.dataset.i);
  else if(act.dataset.act==='tomorrow'){ const d=new Date(); d.setDate(d.getDate()+1); setWhen(new Date(d.getFullYear(),d.getMonth(),d.getDate(),6,0),true); $('#mode [data-m=depart]').click(); $('#go').click(); }
  else if(act.dataset.act==='later'){
    act.disabled=true; const last=Math.max(...JR.raw.map(j=>j.leave));
    try{
      const more=(await Eng.call('search',JR.ymd,point(JR.a),point(JR.b),last+60,5)).filter(j=>!JR.raw.some(r=>jkey(r)===jkey(j)));
      if(!more.length){ act.textContent='Plus aucun départ'; return; }
      JR.raw.push(...more); const open=$$('#results .trip.open').map(c=>jkey(JR.res[+c.dataset.i])); renderResults(true);
      $$('#results .trip').forEach(c=>{ if(open.includes(jkey(JR.res[+c.dataset.i]))) toggleTrip(c,true); });
    }catch(err){ act.disabled=false; toast('Impossible de charger la suite'); }
  }
});
const b64e=o=>{ let b=''; new TextEncoder().encode(JSON.stringify(o)).forEach(c=>{ b+=String.fromCharCode(c); }); return btoa(b).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); };
const b64d=t=>{ const b=atob(t.replace(/-/g,'+').replace(/_/g,'/')); return JSON.parse(new TextDecoder().decode(Uint8Array.from(b,c=>c.charCodeAt(0)))); };
function shareURL(){
  const q=JR, pt=x=>[x.label,+(+x.lat).toFixed(5),+(+x.lon).toFixed(5)];
  return location.href.split('#')[0].split('?')[0]+'#t='+b64e({a:pt(q.a),b:pt(q.b),d:q.ymd,t:fmt(q.target),m:q.arriveMode?'a':'d'});
}
async function shareTrip(i){
  const j=JR&&JR.res[i]; if(!j) return;
  const lines=j.legs.filter(l=>l.type==='ride').map(l=>l.route.short);
  const url=shareURL();
  const text=JR.a.label+' → '+JR.b.label+'\nDépart '+fmt(j.leave)+' · arrivée '+fmt(j.arrive)+' ('+durStr(j.arrive-j.leave)+')\nLigne'+(lines.length>1?'s':'')+' '+lines.join(' puis ');
  try{
    if(navigator.share){ await navigator.share({title:'Mon trajet en bus',text,url}); return; }
  }catch(e){ if(e&&e.name==='AbortError') return; }
  try{ await navigator.clipboard.writeText(text+'\n'+url); toast('Trajet copié, avec son lien'); }
  catch(e){ window.prompt('Copie ce lien :',text+'\n'+url); }
}
// ---------- alarme avant le bus ----------
let ALARMS=lsGet('mb_alarms',[]); if(!Array.isArray(ALARMS)) ALARMS=[];
const alarmSave=()=>lsSet('mb_alarms',ALARMS);
const isAndroid=/android/i.test(navigator.userAgent);
function alarmRing(a){
  try{ navigator.vibrate&&navigator.vibrate([400,200,400,200,800]); }catch(e){} beep(); setTimeout(beep,600);
  toast(ic('alarm','width:18px;height:18px;vertical-align:-3px')+' '+esc(a.msg),{sticky:true});
  try{ if('Notification' in window&&Notification.permission==='granted'){ if(REG&&REG.showNotification) REG.showNotification('Alarme bus',{body:a.msg,tag:'alarm-'+a.t,vibrate:[400,200,400],requireInteraction:true}); else new Notification('Alarme bus',{body:a.msg}); } }catch(e){}
}
function alarmCheck(){
  const now=Date.now(); let ch=false;
  for(const a of ALARMS.slice()) if(a.t<=now){ ALARMS.splice(ALARMS.indexOf(a),1); ch=true; if(now-a.t<15*60000) alarmRing(a); }
  if(ch) alarmSave();
}
setInterval(alarmCheck,5000); alarmCheck();
const icsDate=d=>d.getUTCFullYear()+pad(d.getUTCMonth()+1)+pad(d.getUTCDate())+'T'+pad(d.getUTCHours())+pad(d.getUTCMinutes())+pad(d.getUTCSeconds())+'Z';
const icsText=s=>String(s).replace(/\\/g,'\\\\').replace(/;/g,'\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
function openAlarm(i){
  const q=JR, j=q&&q.res[i]; if(!j) return;
  const ride=j.legs.find(l=>l.type==='ride'); if(!ride) return;
  const at=sec=>{ const d=dateOfYmd(q.ymd); return new Date(d.getFullYear(),d.getMonth(),d.getDate(),0,0,Math.round(sec)); };
  const bus=at(ride.dep), stopName=D.stops[ride.from].name;
  const msg='Bus '+ride.route.short+' à '+fmt(ride.dep)+' · '+stopName;
  let al=new Date(bus.getTime()-(+lsGet('mb_alarm_min',5)||5)*60000), wh, wm;
  const MIN=[5,10,15,20,30,45];
  openSheet('<div class="sh"><h2 id="sheet-t">Alarme</h2><button class="btn" type="button" data-x data-focus>Fermer</button></div>'
    +'<div class="alinfo">'+badge(ride.route)+'<span>départ à <b>'+fmt(ride.dep)+'</b> · '+esc(stopName)+'</span></div>'
    +'<div class="albig"><b id="alt">--:--</b><small id="alsub"></small></div>'
    +'<div class="quick" id="almin">'+MIN.map(m=>'<button class="chip" type="button" data-m="'+m+'" aria-pressed="false">'+m+' min avant</button>').join('')+'</div>'
    +'<div class="wheels"><div class="wheel" id="al-h" role="spinbutton" tabindex="0" aria-label="Heure de l\'alarme" aria-valuemin="0" aria-valuemax="23"></div><span class="sep" aria-hidden="true">:</span><div class="wheel" id="al-m" role="spinbutton" tabindex="0" aria-label="Minutes de l\'alarme" aria-valuemin="0" aria-valuemax="59"></div></div>'
    +'<div class="alact"><button class="btn pri" type="button" id="al-set">'+ic('alarm','width:19px;height:19px')+'Régler l\'alarme</button>'
    +'<button class="btn" type="button" id="al-cal">'+ic('clock','width:19px;height:19px')+'Rappel dans l\'agenda</button></div>'
    +'<p class="alnote" id="alnote"></p>',
  el=>{
    const upd=()=>{
      const mins=Math.round((bus-al)/60000), past=al.getTime()<=Date.now(), today=ymdOfDate(al)===ymdOfDate(new Date());
      el.querySelector('#alt').textContent=pad(al.getHours())+':'+pad(al.getMinutes());
      el.querySelector('#alsub').textContent=(mins>0?(mins>=60?Math.floor(mins/60)+' h '+pad(mins%60)+' min':mins+' min')+' avant le bus':mins===0?'à l\'heure du bus':'après le départ du bus')+(today?'':' · '+al.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'}));
      el.querySelectorAll('#almin [data-m]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.m===mins));
      el.querySelector('#al-set').disabled=past||mins<0; el.querySelector('#al-cal').disabled=mins<0;
      el.querySelector('#alnote').textContent=mins<0?'L\'alarme doit sonner avant le départ du bus.':past?'Cette heure est déjà passée.':isAndroid?'« Régler l\'alarme » ouvre l\'appli Horloge du téléphone avec l\'heure déjà remplie.':'Sur ordinateur, l\'alarme sonne tant que cette page reste ouverte.';
    };
    const fromWheels=()=>{ let d=new Date(al.getFullYear(),al.getMonth(),al.getDate(),al.getHours(),al.getMinutes()); if(d>bus) d=new Date(d.getTime()-86400000); al=d; upd(); };
    wh=wheel(el.querySelector('#al-h'),24,()=>al.getHours(),h=>{ al=new Date(al.getFullYear(),al.getMonth(),al.getDate(),h,al.getMinutes()); fromWheels(); });
    wm=wheel(el.querySelector('#al-m'),60,()=>al.getMinutes(),m=>{ al=new Date(al.getFullYear(),al.getMonth(),al.getDate(),al.getHours(),m); fromWheels(); });
    upd();
    el.querySelector('[data-x]').onclick=()=>closeSheet();
    el.querySelector('#almin').onclick=e=>{ const b=e.target.closest('[data-m]'); if(!b) return; al=new Date(bus.getTime()-(+b.dataset.m)*60000); wh.go(al.getHours(),true); wm.go(al.getMinutes(),true); upd(); };
    el.querySelector('#al-set').onclick=()=>{
      const mins=Math.round((bus-al)/60000); lsSet('mb_alarm_min',mins>0?mins:5);
      ALARMS.push({t:al.getTime(),msg}); alarmSave();
      try{ if('Notification' in window&&Notification.permission==='default') Notification.requestPermission(); }catch(e){}
      const hhmm=pad(al.getHours())+':'+pad(al.getMinutes());
      if(isAndroid){
        let left=false; const onv=()=>{ if(document.hidden) left=true; }; document.addEventListener('visibilitychange',onv);
        setTimeout(()=>{ document.removeEventListener('visibilitychange',onv); if(!left) toast('L\'Horloge ne s\'est pas ouverte ? Utilise « Rappel dans l\'agenda ».',{ms:6000}); },1800);
        location.href='intent:#Intent;action=android.intent.action.SET_ALARM;i.android.intent.extra.alarm.HOUR='+al.getHours()+';i.android.intent.extra.alarm.MINUTES='+al.getMinutes()+';S.android.intent.extra.alarm.MESSAGE='+encodeURIComponent(msg)+';B.android.intent.extra.alarm.SKIP_UI=false;end';
      } else { closeSheet(); toast('Alarme réglée à '+hhmm); }
    };
    el.querySelector('#al-cal').onclick=()=>{
      const mins=Math.max(0,Math.round((bus-al)/60000)), end=at(j.arrive), uid='mb-'+bus.getTime()+'@montbus';
      const ics=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Montauban en bus//FR','BEGIN:VEVENT','UID:'+uid,'DTSTAMP:'+icsDate(new Date()),'DTSTART:'+icsDate(bus),'DTEND:'+icsDate(end>bus?end:new Date(bus.getTime()+600000)),
        'SUMMARY:'+icsText('Bus '+ride.route.short+' · '+stopName),'DESCRIPTION:'+icsText(q.a.label+' → '+q.b.label+'\nDépart '+fmt(ride.dep)+' · arrivée '+fmt(j.arrive)),
        'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+icsText(msg),'TRIGGER:-PT'+mins+'M','END:VALARM','END:VEVENT','END:VCALENDAR'].join('\r\n');
      const url=URL.createObjectURL(new Blob([ics],{type:'text/calendar'})), a=document.createElement('a');
      a.href=url; a.download='bus-'+ride.route.short+'.ics'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
      toast('Ouvre le fichier téléchargé pour l\'ajouter à l\'agenda',{ms:5000});
    };
  });
}
// compte à rebours « Dans X min » tenu à jour
setInterval(()=>{
  if(document.hidden||!JR||JR.ymd!==ymdOfDate(new Date())||JR.arriveMode) return; const now=nowSecOf();
  $$('#results .trip').forEach(c=>{
    const m=Math.round((+c.dataset.leave-now)/60), tag=c.querySelector('[data-soon]');
    if(m<0||m>120){ if(tag) tag.remove(); return; }
    const txt=m<=0?'Maintenant':'Dans '+m+' min';
    if(tag){ if(tag.textContent!==txt) tag.textContent=txt; } else c.querySelector('.tags').insertAdjacentHTML('afterbegin','<span class="tag soon" data-soon>'+txt+'</span>');
  });
},20000);

// ---------- carte (MapLibre auto-hébergé, chargé à la demande) ----------
let MLP=null; const maps=new Set();
function loadMapLibre(){
  if(window.maplibregl) return Promise.resolve(true); if(MLP) return MLP;
  MLP=new Promise(res=>{
    const css=document.createElement('link'); css.rel='stylesheet'; css.href='vendor/maplibre-gl.css'; document.head.appendChild(css);
    const s=document.createElement('script'); s.src='vendor/maplibre-gl.js'; s.onload=()=>res(!!window.maplibregl); s.onerror=()=>{ MLP=null; res(false); };
    document.head.appendChild(s); setTimeout(()=>res(!!window.maplibregl),15000);
  }); return MLP;
}
function resetMaps(){ const old=[...maps]; maps.clear(); for(const m of old){ try{ m.map.remove(); }catch(e){} if(m.box){ m.box.innerHTML=''; if(m.reopen) m.reopen(); } } }
// en mode sombre la carte est inversée par un filtre CSS : on pré-inverse nos couleurs pour qu'elles s'affichent comme voulu
function preInv(hex){
  const n=parseInt(hex.replace('#',''),16), r=n>>16&255, g=n>>8&255, b=n&255, cl=v=>Math.max(0,Math.min(255,v));
  const R=cl(-0.574*r+1.43*g+0.144*b), G=cl(0.426*r+0.43*g+0.144*b), B=cl(0.426*r+1.43*g-0.856*b);
  return 'rgb('+Math.round(255-R)+','+Math.round(255-G)+','+Math.round(255-B)+')';
}
const mcol=c=>isDark()?preInv(c):c;
function dot(color,size,border){ const e=document.createElement('div'); e.style.cssText='width:'+size+'px;height:'+size+'px;border-radius:50%;background:#fff;border:'+border+'px solid '+color+';box-shadow:0 4px 12px rgba(0,0,0,.45);cursor:pointer'; return e; }
async function makeMap(box,bounds,pad){
  const ok=await loadMapLibre(); if(!ok) return null;
  box.innerHTML='';
  const map=new maplibregl.Map({container:box,style:'https://tiles.openfreemap.org/styles/'+(isDark()?'positron':'liberty'),bounds,fitBoundsOptions:{padding:pad||46,maxZoom:16},attributionControl:{compact:true},dragRotate:false,pitchWithRotate:false});
  map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right'); map.scrollZoom.disable();
  const rec={map,box}; maps.add(rec); setTimeout(()=>{ try{ map.resize(); }catch(e){} },350);
  return rec;
}
async function showTripMap(card,btn){
  const j=JR.res[+card.dataset.i], a=JR.a, b=JR.b; let box=card.querySelector('.mapbox');
  if(box){ box.hidden=!box.hidden; btn.lastChild.textContent=box.hidden?'Voir la carte':'Masquer la carte'; return; }
  box=document.createElement('div'); box.className='mapbox'; box.innerHTML='<div class="ml">Chargement de la carte…</div>';
  card.querySelector('.detail').insertBefore(box,card.querySelector('.tact')); btn.lastChild.textContent='Masquer la carte';
  const pts=[[a.lon,a.lat],[b.lon,b.lat]]; j.legs.forEach(l=>{ if(l.type==='ride') l.stops.forEach(i=>pts.push([D.stops[i].lon,D.stops[i].lat])); });
  const w=Math.min(...pts.map(p=>p[0])),e=Math.max(...pts.map(p=>p[0])),s=Math.min(...pts.map(p=>p[1])),n=Math.max(...pts.map(p=>p[1]));
  let rec=null; try{ rec=await makeMap(box,[[w,s],[e,n]],50); }catch(err){ rec=null; }
  if(!rec){ box.outerHTML=mapSVG(j,a,b); return; }
  const map=rec.map, dark=isDark();
  rec.reopen=()=>{ if(card.isConnected&&!box.hidden) showTripMapAgain(card,box); };
  map.on('load',()=>{
    const rides=[],walks=[]; let cur=[a.lon,a.lat];
    for(const l of j.legs) if(l.type==='ride'){
      const p=l.stops.map(i=>[D.stops[i].lon,D.stops[i].lat]);
      walks.push({type:'Feature',geometry:{type:'LineString',coordinates:[cur,p[0]]},properties:{}});
      rides.push({type:'Feature',geometry:{type:'LineString',coordinates:p},properties:{c:mcol(routeColor(l.route))}}); cur=p[p.length-1];
    }
    walks.push({type:'Feature',geometry:{type:'LineString',coordinates:[cur,[b.lon,b.lat]]},properties:{}});
    map.addSource('walk',{type:'geojson',data:{type:'FeatureCollection',features:walks}});
    map.addSource('ride',{type:'geojson',data:{type:'FeatureCollection',features:rides}});
    map.addLayer({id:'walk',type:'line',source:'walk',layout:{'line-cap':'round'},paint:{'line-color':mcol('#6b5b73'),'line-width':4,'line-dasharray':[0.2,2]}});
    map.addLayer({id:'ride-case',type:'line',source:'ride',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':mcol(dark?'#14121c':'#ffffff'),'line-width':11}});
    map.addLayer({id:'ride',type:'line',source:'ride',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','c'],'line-width':6.5}});
    const pop=h=>new maplibregl.Popup({offset:14,closeButton:false,className:'mpop'}).setHTML(h);
    for(const l of j.legs) if(l.type==='ride'){
      const c=routeColor(l.route);
      [[l.from,'<b>'+esc(D.stops[l.from].name)+'</b><br>Montée '+fmt(l.dep)+' · ligne '+esc(l.route.short)],[l.to,'<b>'+esc(D.stops[l.to].name)+'</b><br>Descente '+fmt(l.arr)]].forEach(([i,h])=>{
        new maplibregl.Marker({element:dot(c,16,4)}).setLngLat([D.stops[i].lon,D.stops[i].lat]).setPopup(pop(h)).addTo(map);
      });
    }
    new maplibregl.Marker({element:dot('#12b886',22,5)}).setLngLat([a.lon,a.lat]).setPopup(pop('<b>Départ</b><br>'+esc(a.label))).addTo(map);
    new maplibregl.Marker({element:dot('#ff6b4a',22,5)}).setLngLat([b.lon,b.lat]).setPopup(pop('<b>Arrivée</b><br>'+esc(b.label))).addTo(map);
    map.resize();
  });
}
function showTripMapAgain(card){ const m=card.querySelector('.mapbox'); if(m) m.remove(); const b=card.querySelector('[data-act=map]'); if(b) showTripMap(card,b); }
function mapSVG(j,a,b){
  const segs=[],pts=[[a.lat,a.lon],[b.lat,b.lon]]; let cur=[a.lat,a.lon];
  for(const l of j.legs) if(l.type==='ride'){
    const p=l.stops.map(i=>[D.stops[i].lat,D.stops[i].lon]);
    segs.push({pts:[cur,p[0]],walk:true}); segs.push({pts:p,color:routeColor(l.route)}); cur=p[p.length-1]; pts.push(...p);
  }
  segs.push({pts:[cur,[b.lat,b.lon]],walk:true});
  const lat0=(Math.min(...pts.map(p=>p[0]))+Math.max(...pts.map(p=>p[0])))/2,k=Math.cos(lat0*Math.PI/180);
  const xs=pts.map(p=>p[1]*k),ys=pts.map(p=>-p[0]);
  let x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  const w=Math.max(x1-x0,0.002),h=Math.max(y1-y0,0.002),pd=Math.max(w,h)*0.14; x0-=pd;y0-=pd;
  const W=600,H=Math.min(320,Math.max(160,600*(h+2*pd)/(w+2*pd))),sc=Math.min(W/(w+2*pd),H/(h+2*pd));
  const X=lon=>((lon*k)-x0)*sc,Y=lat=>((-lat)-y0)*sc;
  let s='<svg class="map" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Schéma du trajet (la carte détaillée nécessite une connexion)">';
  for(const g of segs){
    const d=g.pts.map((p,i)=>(i?'L':'M')+X(p[1]).toFixed(1)+' '+Y(p[0]).toFixed(1)).join('');
    s+=g.walk?'<path d="'+d+'" fill="none" stroke="#9b8077" stroke-width="2.5" stroke-dasharray="5 6" stroke-linecap="round"/>':'<path d="'+d+'" fill="none" stroke="'+g.color+'" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  for(const l of j.legs) if(l.type==='ride') for(const i of [l.from,l.to]){ const st=D.stops[i]; s+='<circle cx="'+X(st.lon).toFixed(1)+'" cy="'+Y(st.lat).toFixed(1)+'" r="7" fill="#fff" stroke="'+routeColor(l.route)+'" stroke-width="3.5"/>'; }
  s+='<circle cx="'+X(a.lon).toFixed(1)+'" cy="'+Y(a.lat).toFixed(1)+'" r="9" fill="#2f9e6b" stroke="#fff" stroke-width="3"/><circle cx="'+X(b.lon).toFixed(1)+'" cy="'+Y(b.lat).toFixed(1)+'" r="9" fill="#c8472b" stroke="#fff" stroke-width="3"/></svg>';
  return s;
}

// =====================================================================
//  LIGNES & HORAIRES
// =====================================================================
const LS={route:null,line:null,dir:0,detail:null,date:sod(new Date()),map:null};
function renderLineList(){
  const box=$('#linelist'); if(!box) return;
  if(!D){ box.innerHTML='<div class="notice info">'+ic('info')+'<div class="body">Les horaires ne sont pas encore chargés…</div></div>'; return; }
  const q=E.norm($('#lfilter').value); $('#lsearch').classList.toggle('has',!!$('#lfilter').value);
  let rest=D.lines.filter(l=>!q||E.norm(l.short+' '+l.long).includes(q));
  const groups=[['Lignes urbaines',l=>/^[A-Z]$/.test(l.short)],['Lignes périurbaines',l=>/^\d+$/.test(l.short)],['Scolaire & navettes',()=>true]];
  let html='',i=0;
  for(const [name,fn] of groups){
    const g=rest.filter(fn); rest=rest.filter(l=>!g.includes(l)); if(!g.length) continue;
    html+='<h3 class="cap">'+name+'</h3><div class="lgrid">'+g.map(l=>{ const on=isFavLine(l); return '<div class="lw"><button class="lcard" type="button" data-r="'+esc(l.id)+'" style="--i:'+Math.min(i++,24)+';--c:'+routeColor(l)+'">'+badge(l)+'<span>'+esc(l.long)+'</span></button><button class="favbtn" type="button" data-star="'+esc(l.id)+'" aria-pressed="'+on+'" aria-label="'+(on?'Retirer la ligne '+esc(l.short)+' des favoris':'Ajouter la ligne '+esc(l.short)+' aux favoris')+'">'+ic('star')+'</button></div>'; }).join('')+'</div>';
  }
  box.innerHTML=html||'<div class="notice warn">'+ic('alert')+'<div class="body">Aucune ligne ne correspond.</div></div>';
}
$('#lfilter').addEventListener('input',renderLineList);
$('#lsearch .clr').onclick=()=>{ $('#lfilter').value=''; renderLineList(); $('#lfilter').focus(); };
$('#linelist').addEventListener('click',e=>{
  const s=e.target.closest('[data-star]'); if(s){ const l=D.lines.find(x=>x.id===s.dataset.star); if(l){ const on=toggleFavLine(l); s.setAttribute('aria-pressed',on); s.setAttribute('aria-label',(on?'Retirer la ligne ':'Ajouter la ligne ')+l.short+(on?' des favoris':' aux favoris')); s.classList.remove('pop'); void s.offsetWidth; s.classList.add('pop'); } return; }
  const c=e.target.closest('.lcard'); if(c) navTo('lines',c.dataset.r); });
async function openLine(id){
  const line=D.lines.find(l=>l.id===id); if(!line){ navTo('lines',null,true); return; }
  LS.route=id; LS.line=line; LS.dir=0; LS.date=sod(when.dt); LS.focus=null; wantDate();
  $('#lines-home').hidden=true; $('#line-detail').hidden=false; $('#lmap').hidden=true; $('#lmapbtn').lastChild.textContent='Voir le tracé sur la carte';
  $('#ltitle').innerHTML=badge(LS.line)+'<span class="n">'+esc(LS.line.long)+'</span>'; syncLfav();
  $('#tt').innerHTML='<div class="sk" style="height:200px;border:0"></div>'; $('#ldir').innerHTML='';
  window.scrollTo({top:0,behavior:'auto'});
  renderLineDays(); await loadLineDetail();
}
function renderLineDays(){ dayChips($('#ldays'),LS.date,d=>{ LS.date=d; renderLineDays(); loadLineDetail(); }); }
async function loadLineDetail(){
  const id=LS.route, y=ymdOfDate(LS.date);
  try{ const det=await Eng.call('lineDetail',id,y); if(LS.route!==id||y!==ymdOfDate(LS.date)) return; LS.detail=det; }
  catch(err){ $('#tt').innerHTML='<div class="notice err" style="margin:12px">'+esc(err.message)+'</div>'; return; }
  if(LS.dir>=LS.detail.dirs.length) LS.dir=0;
  renderDirs(); renderTT(); if(!$('#lmap').hidden) renderLineMap();
  applyWant();
}
function closeLine(){
  for(const m of [...maps]) if(m.line){ try{ m.map.remove(); }catch(e){} maps.delete(m); }
  LS.map=null; $('#lmap').innerHTML=''; $('#lmap').hidden=true; LS.route=null; $('#line-detail').hidden=true; $('#lines-home').hidden=false;
}
$('#lback').onclick=()=>navBack('lines');
function renderDirs(){
  const Dd=LS.detail; $('#ldir').innerHTML=Dd.dirs.map((d,i)=>'<button type="button" data-d="'+i+'" aria-pressed="'+(i===LS.dir)+'"><small>Direction</small><b>'+esc(d.label||d.to)+'</b></button>').join('');
}
$('#ldir').addEventListener('click',e=>{ const b=e.target.closest('[data-d]'); if(!b) return; LS.dir=+b.dataset.d; renderDirs(); renderTT(); if(!$('#lmap').hidden) renderLineMap(); });
function renderTT(){
  const dir=LS.detail&&LS.detail.dirs[LS.dir], box=$('#tt'); if(!dir) return;
  const today=ymdOfDate(new Date()), nowSec=nowSecOf(), y=ymdOfDate(LS.date);
  const diff=Math.round((sod(LS.date)-sod(new Date()))/86400000);
  $('#ttinfo').textContent=(diff===0?"Aujourd'hui":diff===1?'Demain':FR_D[LS.date.getDay()]+' '+LS.date.getDate()+' '+FR_M[LS.date.getMonth()])+' · '+dir.cols.length+' départ'+(dir.cols.length>1?'s':'');
  if(!dir.cols.length){ box.innerHTML='<div class="notice warn" style="margin:12px">'+ic('alert')+'<div class="body">Pas de service sur ce sens ce jour-là. Essaie un autre jour.</div></div>'; return; }
  const nx=y===today?dir.cols.findIndex(c=>{ const f=c.t.find(x=>x!==null); return f>=nowSec; }):-1;
  let h='<table><tbody>';
  dir.rows.forEach((s,ri)=>{
    const here=LS.focus&&LS.focus.ri===ri;
    h+='<tr'+(here?' class="here"':ri===0||ri===dir.rows.length-1?' class="end"':'')+'><th scope="row">'+esc(D.stops[s].name)+'</th>';
    dir.cols.forEach((c,ci)=>{ const cl=(ci===nx?'nx ':'')+(here&&LS.focus.ci===ci?'me':''); h+='<td'+(cl.trim()?' class="'+cl.trim()+'"':'')+'>'+(c.t[ri]===null?'<i>·</i>':fmt(c.t[ri]))+'</td>'; });
    h+='</tr>';
  });
  box.innerHTML=h+'</tbody></table>';
  const tdf=LS.focus&&LS.focus.ci>=0?box.querySelector('td.me'):null;
  if(tdf){ const thw=(box.querySelector('th')||{}).offsetWidth||0; box.scrollLeft=Math.max(0,tdf.offsetLeft-thw-(box.clientWidth-thw)/2+tdf.offsetWidth/2); }
  else if(nx>0){ const td=box.querySelector('td.nx'); if(td) box.scrollLeft=Math.max(0,td.offsetLeft-box.clientWidth/2+td.offsetWidth/2); } else box.scrollLeft=0;
}
$('#lmapbtn').onclick=function(){
  const box=$('#lmap'); box.hidden=!box.hidden; this.lastChild.textContent=box.hidden?'Voir le tracé sur la carte':'Masquer la carte';
  if(!box.hidden){ box.innerHTML='<div class="ml">Chargement de la carte…</div>'; renderLineMap(); }
};
async function renderLineMap(){
  const dir=LS.detail&&LS.detail.dirs[LS.dir], box=$('#lmap'); if(!dir) return;
  const coords=(dir.shape&&dir.shape.length>1)?dir.shape:dir.mainLine;
  const stopsFc={type:'FeatureCollection',features:dir.mapStops.map(i=>({type:'Feature',geometry:{type:'Point',coordinates:[D.stops[i].lon,D.stops[i].lat]},properties:{n:D.stops[i].name}}))};
  const all=coords.concat(stopsFc.features.map(f=>f.geometry.coordinates));
  const w=Math.min(...all.map(p=>p[0])),e=Math.max(...all.map(p=>p[0])),s=Math.min(...all.map(p=>p[1])),n=Math.max(...all.map(p=>p[1]));
  const data={lineFc:{type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{}},stopsFc,bounds:[[w,s],[e,n]]};
  const cur=LS.map;
  if(cur&&cur.ready){ cur.map.getSource('lroute').setData(data.lineFc); cur.map.getSource('lstops').setData(stopsFc); cur.map.fitBounds(data.bounds,{padding:46,maxZoom:16,duration:500}); return; }
  if(cur){ cur.pending=data; return; }                 // carte en cours de création : elle utilisera ces données
  const st={pending:data,ready:false,map:null}, route=LS.route; LS.map=st;
  let rec=null; try{ rec=await makeMap(box,data.bounds,46); }catch(err){ rec=null; }
  if(!rec){ if(LS.map===st) LS.map=null; box.innerHTML='<div class="ml">La carte nécessite une connexion internet.</div>'; return; }
  if(LS.route!==route||LS.map!==st){ try{ rec.map.remove(); }catch(x){} maps.delete(rec); return; }
  rec.line=true; rec.reopen=()=>{ if(LS.map===st) LS.map=null; if(!box.hidden&&LS.route) renderLineMap(); };
  st.map=rec.map; const map=rec.map, color=routeColor(LS.line);
  map.on('load',()=>{
    const c=st.pending;
    map.addSource('lroute',{type:'geojson',data:c.lineFc}); map.addSource('lstops',{type:'geojson',data:c.stopsFc});
    map.addLayer({id:'lcase',type:'line',source:'lroute',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':mcol(isDark()?'#14121c':'#ffffff'),'line-width':11}});
    map.addLayer({id:'lline',type:'line',source:'lroute',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':mcol(color),'line-width':6}});
    map.addLayer({id:'lstops',type:'circle',source:'lstops',paint:{'circle-radius':['interpolate',['linear'],['zoom'],11,2.5,15,6],'circle-color':mcol('#ffffff'),'circle-stroke-color':mcol(color),'circle-stroke-width':2.5}});
    map.on('click','lstops',ev=>{ const f=ev.features&&ev.features[0]; if(!f) return; new maplibregl.Popup({closeButton:false,className:'mpop',offset:10}).setLngLat(f.geometry.coordinates).setHTML('<b>'+esc(f.properties.n)+'</b>').addTo(map); });
    map.on('mouseenter','lstops',()=>{ map.getCanvas().style.cursor='pointer'; }); map.on('mouseleave','lstops',()=>{ map.getCanvas().style.cursor=''; });
    st.ready=true; map.resize(); map.fitBounds(c.bounds,{padding:46,maxZoom:16,duration:0});
    if(st.pending!==c){ renderLineMap(); }
  });
}

// =====================================================================
//  ARRÊTS & PROCHAINS PASSAGES
// =====================================================================
const SS={group:null,timer:null,near:null};
function toggleFav(key){ const l=favKeys(), i=l.indexOf(key); if(i>=0) l.splice(i,1); else l.unshift(key); lsSet('mb_fav2',l.slice(0,30)); return i<0; }
function renderStopList(){
  const box=$('#stoplist'); if(!box) return;
  if(!D){ box.innerHTML='<div class="notice info">'+ic('info')+'<div class="body">Les horaires ne sont pas encore chargés…</div></div>'; return; }
  const raw=$('#sfilter').value, q=raw.trim(); $('#ssearch').classList.toggle('has',!!raw);
  let groups=[],title='';
  if(q){ groups=E.searchStops(D,q,12).map(g=>({g})); title=groups.length?'Résultats':''; if(!groups.length){ box.innerHTML='<div class="notice warn">'+ic('alert')+'<div class="body">Aucun arrêt ne correspond à « '+esc(q)+' ».</div></div>'; return; } }
  else if(SS.near){ groups=SS.near; title='Autour de moi'; }
  else { groups=favKeys().map(k=>D.groups.find(g=>g.key===k)).filter(Boolean).map(g=>({g})); title='Favoris'; }
  if(!groups.length){ box.innerHTML='<div class="notice info" style="margin-top:14px">'+ic('info')+'<div class="body">Cherche un arrêt pour voir ses prochains passages, ou touche <b>Autour de moi</b>. Ajoute des arrêts en favoris avec l\'étoile ★ pour les retrouver ici.</div></div>'; return; }
  box.innerHTML='<h3 class="cap">'+title+'</h3><div class="slist">'+groups.map(({g,d,prev},i)=>'<button class="srow" type="button" data-k="'+esc(g.key)+'" style="--i:'+Math.min(i,12)+'"><span class="ic">'+ic('stop')+'</span><span class="lb"><b>'+(q?hl(g.name,q):esc(g.name))+'</b><small>'+(prev?prev:g.ids.length+' quai'+(g.ids.length>1?'x':''))+'</small></span>'+(d!==undefined?'<span class="dist">'+distStr(d)+'</span>':'')+ic('right','color:var(--muted)')+'</button>').join('')+'</div>';
}
$('#sfilter').addEventListener('input',()=>{ SS.near=null; renderStopList(); });
$('#ssearch .clr').onclick=()=>{ $('#sfilter').value=''; renderStopList(); $('#sfilter').focus(); };
$('#stoplist').addEventListener('click',e=>{ const b=e.target.closest('.srow'); if(b) navTo('stops',b.dataset.k); });
$('#near').onclick=function(){
  if(!navigator.geolocation){ toast('Géolocalisation indisponible sur cet appareil'); return; }
  if(!D){ toast('Horaires en cours de chargement…'); return; }
  const btn=this; btn.disabled=true;
  navigator.geolocation.getCurrentPosition(async p=>{
    btn.disabled=false;
    const list=D.groups.map(g=>({g,d:E.distM(p.coords.latitude,p.coords.longitude,g.lat,g.lon)})).filter(x=>x.d<=1200).sort((a,b)=>a.d-b.d).slice(0,8);
    $('#sfilter').value=''; SS.near=list;
    if(!list.length){ SS.near=null; $('#stoplist').innerHTML='<div class="notice warn" style="margin-top:14px">'+ic('alert')+'<div class="body">Aucun arrêt à moins de 1,2 km de ta position.</div></div>'; return; }
    renderStopList();
    // aperçu des prochaines lignes de chaque arrêt
    const ymd=ymdOfDate(new Date()), now=nowSecOf();
    await Promise.all(list.map(async x=>{ try{ const d=await Eng.call('departures',ymd,x.g.ids,now,10); const seen=new Map(); d.forEach(z=>{ if(!seen.has(z.route.short)) seen.set(z.route.short,z); }); x.prev=[...seen.values()].slice(0,4).map(z=>badge(z.route)).join('')+(d[0]?'<span>prochain '+fmt(d[0].dep)+'</span>':'<span>plus de passage</span>'); }catch(e){} }));
    if(SS.near===list) renderStopList();
  },err=>{ btn.disabled=false; toast(err&&err.code===1?'Position refusée : autorise-la dans les réglages du navigateur':'Position indisponible'); },{enableHighAccuracy:true,timeout:9000,maximumAge:30000});
};
async function openStop(key){
  const g=D&&D.groups.find(x=>x.key===key); if(!g) return; SS.group=g;
  $('#stops-home').hidden=true; $('#stop-detail').hidden=false; $('#stitle').textContent=g.name;
  const fav=favKeys().includes(key); $('#sfav').setAttribute('aria-pressed',fav); $('#sfav').setAttribute('aria-label',fav?'Retirer des favoris':'Ajouter aux favoris');
  $('#sdeps').innerHTML='<div class="sk" style="height:200px;border:0"></div>'; $('#supd').textContent='';
  window.scrollTo({top:0,behavior:'auto'});
  await refreshDeps(); startStopTimer();
}
function closeStop(){
  stopStopTimer(); SS.group=null; $('#stop-detail').hidden=true; $('#stops-home').hidden=false;
}
$('#sback').onclick=()=>navBack('stops');
async function refreshDeps(){
  const g=SS.group; if(!g) return;
  let list;
  try{ list=await Eng.call('departures',ymdOfDate(new Date()),g.ids,Math.max(0,nowSecOf()-30),24); }
  catch(err){ $('#sdeps').innerHTML='<div class="notice err" style="margin:12px">'+esc(err.message)+'</div>'; return; }
  if(SS.group!==g) return; const now=nowSecOf();
  if(!list.length){ $('#sdeps').innerHTML='<div style="padding:18px;color:var(--muted)">Plus aucun passage prévu aujourd\'hui à cet arrêt.</div>'; }
  else $('#sdeps').innerHTML=list.map(x=>{
    const m=Math.round((x.dep-now)/60), soon=m<=1, rel=x.dep>=86400?'demain':soon?'À l\'approche':m<60?'dans '+m+' min':'dans '+Math.floor(m/60)+' h '+pad(m%60);
    return '<button type="button" class="dep'+(soon?' now':'')+'" data-r="'+esc(x.rid||'')+'" data-s="'+x.stop+'" data-t="'+x.dep+'" data-h="'+esc(x.headsign||'')+'" aria-label="Ligne '+esc(x.route.short)+' vers '+esc(x.headsign||'')+' à '+fmt(x.dep)+' : voir la ligne complète">'+badge(x.route)+'<div class="hs"><b>'+esc(x.headsign||x.route.long||'')+'</b><small>'+esc(D.stops[x.stop].name)+'</small></div><div class="wh"><b>'+fmt(x.dep)+'</b><small>'+rel+'</small></div>'+ic('left').replace('class="i"','class="i go"')+'</button>';
  }).join('');
  const n=new Date(); $('#supd').innerHTML=ic('clock','width:15px;height:15px')+'Mis à jour à '+pad(n.getHours())+':'+pad(n.getMinutes())+' · horaires théoriques';
}
$('#sdeps').addEventListener('click',e=>{
  const b=e.target.closest('button.dep'); if(!b||!b.dataset.r) return;
  const dep=+b.dataset.t; LS.want={stop:+b.dataset.s,dep:dep%86400,day:dep>=86400?1:0,headsign:b.dataset.h};
  if(LS.route===b.dataset.r){ navTo('lines',b.dataset.r); wantDate(); renderLineDays(); loadLineDetail(); }
  else navTo('lines',b.dataset.r);
});
function wantDate(){ if(!LS.want) return; const d=sod(new Date()); d.setDate(d.getDate()+LS.want.day); LS.date=d; }
// choisit le sens, la colonne et la ligne du passage touché dans la fiche d'un arrêt
function applyWant(){
  const w=LS.want; if(!w||!LS.detail) return; LS.want=null; LS.focus=null;
  const nm=s=>E.norm(D.stops[s].name), target=nm(w.stop), hs=E.norm(w.headsign||'');
  let best=-1,bestScore=-1,bestRi=-1;
  LS.detail.dirs.forEach((d,i)=>{ const ri=d.rows.findIndex(s=>s===w.stop||nm(s)===target); if(ri<0) return;
    let sc=1; if(ri<d.rows.length-1) sc+=1; if(hs&&(E.norm(d.label||'')===hs||E.norm(nm(d.rows[d.rows.length-1]))===hs)) sc+=2;
    if(d.cols.some(c=>c.t[ri]===w.dep)) sc+=1; if(sc>bestScore){ best=i; bestScore=sc; bestRi=ri; } });
  if(best<0) return;
  LS.dir=best; const d=LS.detail.dirs[best], ci=d.cols.findIndex(c=>c.t[bestRi]===w.dep);
  LS.focus={ri:bestRi,ci}; renderDirs(); renderTT();
  const tr=$('#tt tr.here'); if(tr){ setTimeout(()=>tr.scrollIntoView({block:'center',behavior:REDUCED?'auto':'smooth'}),80); }
}
function startStopTimer(){ stopStopTimer(); SS.timer=setInterval(()=>{ if(!document.hidden&&curTab==='stops'&&SS.group) refreshDeps(); },20000); }
function stopStopTimer(){ clearInterval(SS.timer); SS.timer=null; }
$('#sfav').onclick=function(){
  if(!SS.group) return; const on=toggleFav(SS.group.key); this.setAttribute('aria-pressed',on); this.setAttribute('aria-label',on?'Retirer des favoris':'Ajouter aux favoris');
  this.classList.remove('pop'); void this.offsetWidth; this.classList.add('pop'); toast(on?'Arrêt ajouté aux favoris':'Arrêt retiré des favoris');
};
function useStopAs(key){
  if(!SS.group) return; const it=stopItem(SS.group); sel[key]=it; $('#'+key).value=it.label; syncField(key); pushRecent(it);
  navTo('route'); setTimeout(()=>{ const other=key==='from'?'to':'from'; if(!$('#'+other).value) $('#'+other).focus(); },60);
}
$('#sfrom').onclick=()=>useStopAs('from'); $('#sto').onclick=()=>useStopAs('to');


// =====================================================================
//  FAVORIS DE LIEUX (Maison, Travail, autres) — arrêts favoris : onglet Arrêts
// =====================================================================
function favs(){ const f=lsGet('mb_favs',{})||{}; return {home:f.home||null,work:f.work||null,list:Array.isArray(f.list)?f.list:[]}; }
const saveFavs=f=>lsSet('mb_favs',f);
let favEdit=false;
const shortLbl=t=>{ t=String(t||'').split(',')[0]; return t.length>22?t.slice(0,21)+'…':t; };
function favItem(r){
  if(r.key&&D){ const g=D.groups.find(x=>x.key===r.key); if(g) return stopItem(g); }
  return {type:'poi',icon:'pin',label:r.label,sub:r.sub||'',lat:+r.lat,lon:+r.lon};
}
function renderFavs(){
  const f=favs(); let h='';
  const chip=(k,icon,name,it)=>it
    ?'<button type="button" class="fv" data-k="'+k+'">'+ic(icon)+'<span>'+esc(name)+'</span>'+(favEdit?'<span class="x" data-del="'+k+'" role="button" aria-label="Supprimer '+esc(name)+'">'+ic('x')+'</span>':'')+'</button>'
    :'<button type="button" class="fv empty" data-k="'+k+'">'+ic('plus')+esc(name)+'</button>';
  h+=chip('home','home','Maison',f.home)+chip('work','brief','Travail',f.work);
  f.list.forEach((it,i)=>{ h+=chip('l'+i,'star',shortLbl(it.label),it); });
  if(f.list.length<6) h+='<button type="button" class="fv add" data-k="add">'+ic('plus')+'Favori</button>';
  if(f.home||f.work||f.list.length) h+='<button type="button" class="fv ed" data-k="edit" aria-label="'+(favEdit?'Terminer la modification des favoris':'Modifier les favoris')+'">'+(favEdit?ic('check')+'Fini':ic('edit'))+'</button>';
  $('#favs').innerHTML=h;
}
function setDest(it,thenGo){
  sel.to=it; $('#to').value=it.label; syncField('to'); setNote('search');
  const fv=$('#from').value.trim();
  if(!fv||fv==='Localisation…'){ sel.from=null; useGps(thenGo?()=>$('#go').click():undefined); }
  else if(thenGo) $('#go').click();
}
$('#favs').addEventListener('click',async e=>{
  const b=e.target.closest('.fv'); if(!b) return; const k=b.dataset.k; const f=favs();
  if(k==='edit'){ favEdit=!favEdit; renderFavs(); return; }
  const del=e.target.closest('[data-del]');
  if(del){ const d=del.dataset.del; if(d==='home') f.home=null; else if(d==='work') f.work=null; else f.list.splice(+d.slice(1),1); saveFavs(f); renderFavs(); toast('Favori supprimé'); return; }
  if(k==='add'||b.classList.contains('empty')){
    const inp=$('#to'); const it=inp.value.trim()?await resolve('to'):null;
    if(!it||it.type==='gps'){ setNote('search','info','Tape d\'abord une adresse ou un arrêt dans <b>« Arrivée »</b>, puis touche <b>'+(k==='home'?'Maison':k==='work'?'Travail':'Favori')+'</b> pour l\'enregistrer.'); inp.focus(); return; }
    const rec={label:it.label,sub:it.sub||'',lat:it.lat,lon:it.lon}; if(it.type==='stop') rec.key=it.key;
    if(k==='home') f.home=rec; else if(k==='work') f.work=rec; else if(!f.list.some(x=>x.label===rec.label)) f.list.push(rec);
    saveFavs(f); renderFavs(); setNote('search'); toast((k==='home'?'Maison':k==='work'?'Travail':'Favori')+' enregistré'); return;
  }
  const it=k==='home'?f.home:k==='work'?f.work:f.list[+k.slice(1)]; if(it) setDest(favItem(it));
});

// =====================================================================
//  ACCUEIL : autour de moi
// =====================================================================
const NEAR={pos:null,timer:null};
const hmStr=m=>m<60?m+' min':Math.floor(m/60)+' h'+(m%60?' '+pad(m%60):'');
(function(){ const h=new Date().getHours(); $('#hello').textContent=(h<5?'Bonne nuit':h<18?'Bonjour':'Bonsoir')+', où va-t-on ?'; })();
async function nearbyRender(){
  if(!D||!NEAR.pos) return; renderMyLines();
  const {lat,lon}=NEAR.pos, now=new Date(), ymd=ymdOfDate(now), nowSec=now.getHours()*3600+now.getMinutes()*60, box=$('#nearlist');
  box.hidden=false;
  if(ymd<D.validFrom||ymd>D.validTo){ box.innerHTML='<div class="nr"><span class="hs"><b>Pas d\'horaires pour aujourd\'hui</b></span></div>'; return; }
  const gs=D.groups.map(g=>({g,d:E.distM(lat,lon,g.lat,g.lon)})).filter(x=>x.d<=800).sort((a,b)=>a.d-b.d).slice(0,4);
  const lists=await Promise.all(gs.map(async x=>{ try{ return (await Eng.call('departures',ymd,x.g.ids,nowSec,10)).map(z=>({g:x.g,d:x.d,x:z})); }catch(e){ return []; } }));
  if(!NEAR.pos||NEAR.pos.lat!==lat) return;
  const items=lists.flat().sort((a,b)=>a.x.dep-b.x.dep), seen=new Set(), rows=[];
  for(const it of items){ const k=it.x.route.short+'|'+it.x.headsign+'|'+it.g.name; if(seen.has(k)) continue; seen.add(k); rows.push(it); if(rows.length>=4) break; }
  if(!rows.length){
    box.innerHTML='<div class="nr"><span class="hs"><b>'+(gs.length?'Plus de bus aujourd\'hui près de toi':'Aucun arrêt à moins de 800 m')+'</b></span></div>';
    $('#heroline').textContent=gs.length?'Service terminé pour ce soir':'Aucun arrêt tout près'; $('#herosub').textContent=''; return;
  }
  const m0=Math.round((rows[0].x.dep-nowSec)/60);
  $('#heroline').textContent='Prochain bus : '+rows[0].x.route.short+' '+(m0<=0?'maintenant':'dans '+hmStr(m0));
  $('#herosub').textContent='Autour de ta position';
  box.innerHTML=rows.map((r,i)=>{ const m=Math.round((r.x.dep-nowSec)/60);
    return '<div class="nr" style="--i:'+i+'">'+badge(r.x.route)+'<span class="hs"><b>'+esc(r.x.headsign||r.x.route.long||'')+'</b><small>'+esc(r.g.name)+' · '+Math.round(r.d/10)*10+' m</small></span><span class="wh">'+(m<=0?'Maintenant':fmt(r.x.dep))+(m>0?'<small>dans '+hmStr(m)+'</small>':'')+'</span></div>'; }).join('');
}
function nearby(auto){
  if(!navigator.geolocation){ if(!auto) toast('Géolocalisation indisponible sur cet appareil'); return; }
  const btn=$('#nearbtn'); if(!auto){ btn.disabled=true; btn.textContent='Je cherche…'; }
  navigator.geolocation.getCurrentPosition(p=>{
    NEAR.pos={lat:p.coords.latitude,lon:p.coords.longitude}; btn.disabled=false; btn.textContent='Actualiser';
    nearbyRender(); clearInterval(NEAR.timer); NEAR.timer=setInterval(()=>{ if(!document.hidden) nearbyRender(); },30000);
  },err=>{ btn.disabled=false; btn.textContent='Voir'; if(!auto) toast(err&&err.code===1?'Position refusée : autorise-la dans les réglages du navigateur':'Position indisponible'); },{enableHighAccuracy:true,timeout:9000,maximumAge:20000});
}
function heroMin(v){ $('#nearbox').classList.toggle('min',v); const b=$('#herotog'); b.setAttribute('aria-expanded',!v); b.setAttribute('aria-label',v?'Agrandir':'Réduire'); lsSet('mb_hero',v?1:0); }
$('#herotog').onclick=()=>heroMin(!$('#nearbox').classList.contains('min'));
if(lsGet('mb_hero',0)==1) heroMin(true);
$('#nearbtn').onclick=()=>{ if(!D){ toast('Horaires en cours de chargement…'); return; } nearby(false); };

// =====================================================================
//  LIGNES FAVORITES : étoile dans « Lignes », rangée « Mes lignes » sur l'accueil
// =====================================================================
function favLines(){ const a=lsGet('mb_favlines',[]); return Array.isArray(a)?a.filter(f=>f&&f.short):[]; }
const sameLine=(f,l)=>f.id===l.id||f.short===l.short;
const isFavLine=l=>favLines().some(f=>sameLine(f,l));
function toggleFavLine(l){
  let a=favLines(); const on=!a.some(f=>sameLine(f,l));
  a=on?a.concat([{id:l.id,short:l.short}]):a.filter(f=>!sameLine(f,l));
  lsSet('mb_favlines',a); renderMyLines(); syncLfav();
  toast(on?'Ligne '+esc(l.short)+' ajoutée à l\'accueil':'Ligne '+esc(l.short)+' retirée des favoris'); return on;
}
function syncLfav(){
  const b=$('#lfav'); if(!b||!LS.line) return; const on=isFavLine(LS.line);
  b.setAttribute('aria-pressed',on); b.setAttribute('aria-label',on?'Retirer des lignes favorites':'Ajouter aux lignes favorites');
}
$('#lfav').onclick=function(){
  if(!LS.line) return; const on=toggleFavLine(LS.line); this.classList.remove('pop'); void this.offsetWidth; this.classList.add('pop');
  const k=[...document.querySelectorAll('#linelist [data-star]')].find(x=>x.dataset.star===LS.line.id); if(k) k.setAttribute('aria-pressed',on);
};
let mlSeq=0;
async function renderMyLines(){
  const box=$('#mylines'), row=$('#mlrow'); if(!box) return;
  if(!D){ box.hidden=true; return; }
  const favs=favLines().map(f=>D.lines.find(l=>l.id===f.id)||D.lines.find(l=>l.short===f.short)).filter(Boolean);
  box.hidden=false;
  if(!favs.length){ row.innerHTML='<button class="ml add" type="button" data-add="1">'+ic('star')+'Ajoute tes lignes préférées</button>'; return; }
  const seq=++mlSeq, info=new Map(); let located=false;
  const paint=()=>{ if(seq!==mlSeq) return; const ns=nowSecOf();
    row.innerHTML=favs.map((l,i)=>{ const n=info.get(l.short); let mid,end='';
      if(n){ const m=Math.round((n.x.dep-ns)/60); mid='<b>'+esc(n.x.headsign||l.long)+'</b><small>'+esc(n.g.name)+' · '+Math.round(n.d/10)*10+' m</small>'; end='<span class="wh">'+fmt(n.x.dep)+'<small>'+(m<=0?'maintenant':'dans '+hmStr(m))+'</small></span>'; }
      else if(located) mid='<b>Ligne '+esc(l.short)+'</b><small>Pas de passage près de toi</small>';
      else mid='<b>'+esc(l.long)+'</b><small>Voir les horaires</small>';
      return '<button class="ml" type="button" data-r="'+esc(l.id)+'" style="--i:'+i+';--c:'+routeColor(l)+'">'+badge(l)+'<span class="mt">'+mid+'</span>'+end+'</button>'; }).join(''); };
  paint();
  if(!NEAR.pos) return;
  const now=new Date(), ymd=ymdOfDate(now), ns=nowSecOf();
  if(ymd<D.validFrom||ymd>D.validTo) return;
  const {lat,lon}=NEAR.pos, want=new Set(favs.map(l=>l.short));
  const gs=D.groups.map(g=>({g,d:E.distM(lat,lon,g.lat,g.lon)})).filter(x=>x.d<=1500).sort((a,b)=>a.d-b.d).slice(0,8);
  const lists=await Promise.all(gs.map(async x=>{ try{ return (await Eng.call('departures',ymd,x.g.ids,ns,60)).map(z=>({g:x.g,d:x.d,x:z})); }catch(e){ return []; } }));
  if(seq!==mlSeq) return; located=true;
  for(const it of lists.flat()){ if(!want.has(it.x.route.short)) continue; const c=info.get(it.x.route.short); if(!c||it.x.dep<c.x.dep) info.set(it.x.route.short,it); }
  paint();
}
$('#mlrow').addEventListener('click',e=>{ const b=e.target.closest('.ml'); if(!b) return; if(b.dataset.add) navTo('lines'); else navTo('lines',b.dataset.r); });

// =====================================================================
//  LIENS PARTAGÉS (#t=…) ET RACCOURCIS (#go=home|work)
// =====================================================================
function handleHash(){
  const h=location.hash.slice(1); if(!/^(t|go)=/.test(h)) return false;
  if(!D) return true;                                   // traité dès que les horaires sont prêts
  const prm=new URLSearchParams(h);
  try{ history.replaceState(null,'','#'+HASH.route); }catch(e){}
  showTab('route');
  if(prm.get('t')){
    try{
      const o=b64d(prm.get('t')); const mk=x=>({type:'poi',icon:'pin',label:String(x[0]).slice(0,120),sub:'',lat:+x[1],lon:+x[2]});
      const A=mk(o.a), B=mk(o.b); if(![A.lat,A.lon,B.lat,B.lon].every(Number.isFinite)) return true;
      sel.from=A; sel.to=B; $('#from').value=A.label; $('#to').value=B.label; syncField('from'); syncField('to');
      $('#mode [data-m='+(o.m==='a'?'arrive':'depart')+']').click();
      const d=String(o.d||''), tm=String(o.t||'').split(':');
      if(/^\d{8}$/.test(d)&&tm.length===2) setWhen(new Date(+d.slice(0,4),+d.slice(4,6)-1,+d.slice(6,8),+tm[0],+tm[1]),true);
      toast('Trajet partagé chargé'); setTimeout(()=>$('#go').click(),300);
    }catch(e){ toast('Lien de trajet illisible'); }
  } else if(prm.get('go')){
    const f=favs(), it=prm.get('go')==='home'?f.home:f.work;
    if(!it){ toast('Enregistre d\'abord ton '+(prm.get('go')==='home'?'domicile':'travail')+' (bouton Maison / Travail sous les champs).'); return true; }
    when.dt=new Date(); when.auto=true; when.touched=Date.now(); syncWhen();
    $('#mode [data-m=depart]').click(); setDest(favItem(it),true);
  }
  return true;
}

// =====================================================================
//  SUIVI DU TRAJET
// =====================================================================
const FO={j:null,a:null,b:null,segs:[],timer:null,wl:null,alerted:{},watch:null,pos:null,trigger:null};
function buildSegs(j,a,b){
  const segs=[], L=j.legs; let cur=j.leave; const nm=i=>D.stops[i].name;
  segs.push({k:'pre',t0:-1,t1:j.leave,ico:'clock',title:'Prépare-toi',sub:'Départ de '+a.label+' à '+fmt(j.leave)});
  L.forEach((l,idx)=>{
    if(l.type==='walk'){
      const nxt=L.slice(idx+1).find(x=>x.type==='ride'); const to=nxt?'l\'arrêt '+nm(nxt.from):b.label;
      segs.push({k:'walk',t0:cur,t1:cur+l.sec,ico:'walk',title:'Marche jusqu\'à '+to,sub:mins(l.sec)+' min'+(l.dist?' · '+distStr(l.dist):'')}); cur+=l.sec;
    } else {
      if(l.dep>cur) segs.push({k:'wait',t0:cur,t1:l.dep,ico:'clock',title:'Attends le bus '+l.route.short,sub:'à '+nm(l.from)+' · direction '+(l.headsign||''),ride:l});
      segs.push({k:'ride',t0:l.dep,t1:l.arr,ico:'bus',title:'Bus '+l.route.short+' · descends à '+nm(l.to),sub:(l.stops.length-1)+' arrêt'+(l.stops.length>2?'s':'')+' · arrivée '+fmt(l.arr),ride:l}); cur=l.arr;
    }
  });
  segs.push({k:'end',t0:j.arrive,t1:Infinity,ico:'check',title:'Tu es arrivé !',sub:b.label});
  return segs;
}
function startFollow(i){
  const q=JR; if(!q||!q.res[i]) return; const j=q.res[i];
  if(q.ymd!==ymdOfDate(new Date())){ toast('Le suivi est disponible pour un trajet d\'aujourd\'hui'); return; }
  FO.trigger=document.activeElement; FO.j=j; FO.a=q.a; FO.b=q.b; FO.segs=buildSegs(j,q.a,q.b); FO.alerted={};
  const box=$('#follow');
  box.innerHTML='<div class="fh"><b>Suivi du trajet</b><button type="button" class="btn sm" id="fstop" data-focus>'+ic('x','width:16px;height:16px')+'Arrêter</button></div>'
    +'<div class="big"><div class="ico" id="fico"></div><h3 id="ftitle"></h3><p id="fsub"></p><div class="cd" id="fcd"></div><div class="pbar"><i id="fbar"></i></div></div>'
    +'<div class="fw" id="fwarn" role="alert"></div><div class="fl" id="flist"></div>'
    +'<button type="button" class="btn gpsb" id="fgps">'+ic('locate','width:18px;height:18px')+'Activer ma position pour plus de précision</button>';
  box.hidden=false; document.body.classList.add('following');
  ['main','.tabbar','.appbar','footer'].forEach(x=>{ const n=$(x); if(n) n.inert=true; });
  $('#fstop').onclick=stopFollow; $('#fgps').onclick=followGps;
  tickFollow(); clearInterval(FO.timer); FO.timer=setInterval(tickFollow,1000);
  try{ if(navigator.wakeLock) navigator.wakeLock.request('screen').then(w=>{ FO.wl=w; }).catch(()=>{}); }catch(e){}
  try{ if('Notification' in window&&Notification.permission==='default') Notification.requestPermission(); }catch(e){}
  setTimeout(()=>{ const f=$('#fstop'); if(f) f.focus({preventScroll:true}); },60);
}
function stopFollow(){
  if(!FO.j) return; FO.j=null; clearInterval(FO.timer); FO.timer=null; $('#follow').hidden=true; document.body.classList.remove('following');
  ['main','.tabbar','.appbar','footer'].forEach(x=>{ const n=$(x); if(n) n.inert=false; });
  try{ FO.wl&&FO.wl.release(); }catch(e){} FO.wl=null;
  if(FO.watch!=null){ try{ navigator.geolocation.clearWatch(FO.watch); }catch(e){} FO.watch=null; } FO.pos=null;
  if(FO.trigger&&FO.trigger.focus&&document.contains(FO.trigger)) FO.trigger.focus({preventScroll:true});
}
addEventListener('keydown',e=>{ if(e.key==='Escape'&&FO.j&&!sheet) stopFollow(); });
function followGps(){
  if(!navigator.geolocation){ toast('Géolocalisation indisponible'); return; }
  if(FO.watch!=null) return; $('#fgps').lastChild.textContent='Position activée';
  FO.watch=navigator.geolocation.watchPosition(p=>{ FO.pos={lat:p.coords.latitude,lon:p.coords.longitude}; },()=>{ const g=$('#fgps'); if(g) g.lastChild.textContent='Position indisponible'; },{enableHighAccuracy:true,maximumAge:5000});
}
function beep(){ try{ const C=window.AudioContext||window.webkitAudioContext; if(!C) return; const c=new C(), o=c.createOscillator(), g=c.createGain(); o.frequency.value=880; g.gain.value=.15; o.connect(g); g.connect(c.destination); o.start(); setTimeout(()=>{ o.stop(); c.close(); },350); }catch(e){} }
function followAlert(key,msg){
  if(FO.alerted[key]) return; FO.alerted[key]=1;
  const w=$('#fwarn'); if(w){ w.textContent=msg; w.classList.add('on'); }
  try{ navigator.vibrate&&navigator.vibrate([300,150,300,150,600]); }catch(e){} beep();
  try{ if('Notification' in window&&Notification.permission==='granted'){ if(REG&&REG.showNotification) REG.showNotification('Montauban en bus',{body:msg,tag:'follow',vibrate:[300,150,300]}); else new Notification('Montauban en bus',{body:msg}); } }catch(e){}
}
function tickFollow(){
  if(!FO.j||$('#follow').hidden) return;
  const s=nowSecOf(), S=FO.segs;
  let ci=S.findIndex(x=>s<x.t1); if(ci<0) ci=S.length-1; const c=S[ci];
  $('#fico').innerHTML=ic(c.ico); $('#ftitle').textContent=c.title; $('#fsub').textContent=c.sub;
  const rem=c.t1-s, fmtCd=r=>{ r=Math.max(0,Math.round(r)); const m=Math.floor(r/60), ss=r%60; return m>=60?Math.floor(m/60)+' h '+pad(m%60)+' min':(m>0?m+' min '+pad(ss)+' s':ss+' s'); };
  $('#fcd').innerHTML=c.k==='end'?ic('check','width:38px;height:38px;color:var(--ok)'):fmtCd(rem)+'<small>'+(c.k==='pre'?'avant le départ':c.k==='ride'?'avant ta descente':c.k==='wait'?'avant le bus':'de marche')+'</small>';
  const pr=c.k==='end'?1:c.k==='pre'?0:Math.min(1,Math.max(0,(s-c.t0)/Math.max(1,c.t1-c.t0)));
  $('#fbar').style.width=Math.round(pr*100)+'%';
  if(c.k==='ride'){
    const st=D.stops[c.ride.to];
    if(rem<=120) followAlert('r2-'+ci,'Prépare-toi : descente à '+st.name+' dans ~'+Math.max(1,Math.round(rem/60))+' min');
    if(rem<=25) followAlert('r0-'+ci,'Descends au prochain arrêt : '+st.name);
    if(FO.pos){ const d=E.distM(FO.pos.lat,FO.pos.lon,st.lat,st.lon); if(d<350) followAlert('g-'+ci,'Ton arrêt '+st.name+' est à ~'+Math.round(d/10)*10+' m'); }
  }
  if(c.k==='wait'&&rem<=60) followAlert('w-'+ci,'Ton bus '+c.ride.route.short+' arrive : sois prêt à monter');
  if(c.k==='pre'&&rem<=300) followAlert('p-'+ci,'Il est temps de partir dans '+Math.max(1,Math.round(rem/60))+' min');
  if(c.k==='end') followAlert('end','Tu es arrivé à destination');
  $('#flist').innerHTML=S.filter(x=>x.k!=='pre'||ci===0).map(x=>{ const idx=S.indexOf(x), cls=idx<ci?'done':idx===ci?'now':'';
    return '<div class="st '+cls+'"><span class="sti">'+ic(x.ico)+'</span><span class="stt">'+esc(x.title)+'<small>'+esc(x.sub)+'</small></span><time>'+(x.k==='end'?fmt(FO.j.arrive):x.k==='pre'?'':fmt(x.t0))+'</time></div>'; }).join('');
}

// =====================================================================
//  INSTALLATION, MISES À JOUR, ERREURS
// =====================================================================
let deferredInstall=null;
const standalone=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone;
const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent);
addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); deferredInstall=e; if(!standalone) $('#install').hidden=false; });
addEventListener('appinstalled',()=>{ $('#install').hidden=true; toast('Appli installée ! Retrouve-la sur ton écran d\'accueil.'); });
if(isIOS&&!standalone&&/^https?:$/.test(location.protocol)) $('#install').hidden=false;
$('#install').onclick=async()=>{
  if(deferredInstall){ deferredInstall.prompt(); try{ await deferredInstall.userChoice; }catch(e){} deferredInstall=null; $('#install').hidden=true; }
  else toast('Sur iPhone : touche <b>Partager</b> puis <b>Sur l\'écran d\'accueil</b>.',{ms:7000});
};
if('serviceWorker' in navigator&&/^https?:$/.test(location.protocol)){
  const hadController=!!navigator.serviceWorker.controller; let reloading=false, updToast=false;
  const showUpdate=reg=>{
    if(updToast) return; updToast=true;
    toast('Nouvelle version disponible',{sticky:true,action:'Mettre à jour',onAction:close=>{ const w=reg.waiting; if(w) w.postMessage('SKIP_WAITING'); else location.reload(); }});
  };
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(reg=>{
    REG=reg;
    if(reg.waiting&&navigator.serviceWorker.controller) showUpdate(reg);
    reg.addEventListener('updatefound',()=>{ const nw=reg.installing; if(!nw) return; nw.addEventListener('statechange',()=>{ if(nw.state==='installed'&&navigator.serviceWorker.controller) showUpdate(reg); }); });
    const check=()=>reg.update().catch(()=>{});
    document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') check(); });
    setInterval(check,30*60*1000); check();
  }).catch(()=>{});
  // pas de rechargement au tout premier chargement (le service worker prend simplement le contrôle)
  navigator.serviceWorker.addEventListener('controllerchange',()=>{ if(!hadController||reloading) return; reloading=true; location.reload(); });
}
const offNote=()=>setNote('offline',navigator.onLine===false?'info':'',navigator.onLine===false?'Hors ligne · les horaires enregistrés restent disponibles.':'','info');
addEventListener('online',()=>{ offNote(); setDataline(); toast('Connexion rétablie'); if(!D) boot(); else refreshFeed(); });
addEventListener('offline',()=>{ offNote(); setDataline(); });
offNote();
// bouton « Mettre à jour » de l'onglet Infos
$('#verlbl').textContent='Version '+$('#ver').textContent.slice(0,6);
$('#updbtn').onclick=async function(){
  const btn=this, say=t=>{ btn.querySelector('span').textContent=t; }; btn.disabled=true; say('Recherche…');
  try{
    if(!REG&&'serviceWorker' in navigator&&/^https?:$/.test(location.protocol)) REG=await navigator.serviceWorker.getRegistration();
    if(!REG){ say('Rechargement…'); location.reload(); return; }
    await REG.update();
    let w=REG.waiting;
    if(!w&&REG.installing){ const nw=REG.installing; await new Promise(r=>{ if(nw.state==='installed') return r(); nw.addEventListener('statechange',()=>{ if(nw.state==='installed'||nw.state==='redundant') r(); }); setTimeout(r,15000); }); w=REG.waiting; }
    if(w){ say('Installation…'); w.postMessage('SKIP_WAITING'); setTimeout(()=>location.reload(),2500); return; }
    say('Déjà à jour ✓'); setTimeout(()=>{ say('Mettre à jour'); btn.disabled=false; },2500);
  }catch(e){ say('Échec, réessaie'); setTimeout(()=>{ say('Mettre à jour'); btn.disabled=false; },2500); }
};
let errToast=0;
function onFail(e){ console.error(e); if(Date.now()-errToast>8000){ errToast=Date.now(); toast('Un problème est survenu. Si ça persiste, recharge la page.'); } }
addEventListener('error',e=>{ if(e&&e.message&&/ResizeObserver/.test(e.message)) return; onFail(e.error||e.message); });
addEventListener('unhandledrejection',e=>onFail(e.reason));
// l'heure « maintenant » est remise à jour si l'appli reste ouverte longtemps sans y toucher
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible'&&when.auto&&Date.now()-when.touched>5*60000){ when.dt=new Date(); when.touched=Date.now(); syncWhen(); } });

// ---------- démarrage ----------
(function init(){
  render(); syncWhen(); setDataline(); renderFavs(); boot();
  window.__mb={Eng,get D(){return D;},sel,when,OPT,get JR(){return JR;}};     // pour les tests de bout en bout
})();
})();
