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
