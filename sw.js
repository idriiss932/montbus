// Service worker "Montauban en bus" — VERSION est remplacée automatiquement à chaque build (build.py)
const VERSION='mb-c06b087349';
const SHELL=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()));
});
// la nouvelle version attend le feu vert de l'utilisateur (bouton « Mettre à jour »)
self.addEventListener('message',e=>{ if(e.data==='SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('mb-')&&k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

async function networkFirst(req){
  const c=await caches.open(VERSION);
  try{ const r=await fetch(req); if(r&&r.ok) c.put(req,r.clone()); return r; }
  catch(err){ const m=await c.match(req); if(m) return m; throw err; }
}
async function staleWhileRevalidate(req){
  const c=await caches.open(VERSION); const m=await c.match(req);
  const net=fetch(req).then(r=>{ if(r&&(r.ok||r.type==='opaque')) c.put(req,r.clone()); return r; }).catch(()=>m);
  return m||net;
}

self.addEventListener('fetch',e=>{
  const req=e.request; if(req.method!=='GET') return;
  const u=new URL(req.url);
  if(req.mode==='navigate'){
    e.respondWith(caches.open(VERSION).then(c=>c.match('./index.html')).then(m=>m||fetch(req)));
    return;
  }
  if(u.origin===location.origin){ e.respondWith(caches.match(req).then(m=>m||fetch(req))); return; }
  if(/^(www|static)\.data\.gouv\.fr$/.test(u.hostname)){ e.respondWith(networkFirst(req)); return; }
  if(/(^|\.)unpkg\.com$|^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)){ e.respondWith(staleWhileRevalidate(req)); return; }
});
