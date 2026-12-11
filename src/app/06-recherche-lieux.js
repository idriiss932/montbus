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
