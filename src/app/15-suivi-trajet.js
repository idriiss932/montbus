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
