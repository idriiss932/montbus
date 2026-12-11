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
