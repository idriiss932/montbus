// Service worker « Montauban en bus » — 17024abcd4 est remplacé automatiquement à chaque build (build.py).
// Trois caches : coquille de l'appli (renouvelée à chaque version), bibliothèque de carte et horaires GTFS (conservés entre les versions).
const BUILD='17024abcd4';
const SHELL='shell-'+BUILD, LIB='mb-lib';
const FILES=['./','./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES.map(u=>new Request(u,{cache:'reload'})))));
});
// la nouvelle version attend le feu vert de l'utilisateur (bouton « Mettre à jour »)
self.addEventListener('message',e=>{ if(e.data==='SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys()
    .then(ks=>Promise.all(ks.filter(k=>(k.startsWith('shell-')&&k!==SHELL)||/^mb-[0-9a-f]{10}$/.test(k)).map(k=>caches.delete(k))))   // anciennes coquilles (dont l'ancien format mb-<hash>)
    .then(()=>self.clients.claim()));
});

async function cacheFirst(req,name){
  const c=await caches.open(name), hit=await c.match(req);
  if(hit) return hit;
  const r=await fetch(req);
  if(r&&r.ok&&r.type==='basic') c.put(req,r.clone());
  return r;
}

self.addEventListener('fetch',e=>{
  const req=e.request, u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==location.origin) return;     // API, tuiles, horaires : réseau direct (l'appli gère son propre cache de données)
  if(req.mode==='navigate'){
    e.respondWith(caches.open(SHELL).then(c=>c.match('./index.html')).then(m=>m||fetch(req)));
    return;
  }
  if(u.pathname.includes('/vendor/')){ e.respondWith(cacheFirst(req,LIB)); return; }
  e.respondWith(caches.open(SHELL).then(c=>c.match(req,{ignoreSearch:true})).then(m=>m||fetch(req)));
});
