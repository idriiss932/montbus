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
