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
    +'<div class="fold"><div><div class="detail">'+timelineHTML(j)+'<div class="tact"><button class="btn sm" type="button" data-act="map">'+ic('map','width:17px;height:17px')+'Voir la carte</button><button class="btn sm" type="button" data-act="share">'+ic('share','width:17px;height:17px')+'Partager</button>'+(flags.today?'<button class="btn sm" type="button" data-act="follow">'+ic('bell','width:17px;height:17px')+'Suivre</button>':'')+'</div></div></div></div></article>';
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
