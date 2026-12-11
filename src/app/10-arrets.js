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
