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
