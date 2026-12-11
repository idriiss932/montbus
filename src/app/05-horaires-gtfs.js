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
