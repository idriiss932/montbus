const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const E=window.Engine;
const CENTER={lat:44.0176,lon:1.3550};
const DATASET='gtfs-de-la-societe-de-transport-urbain-du-grand-montauban-semtm';
const FALLBACK_URLS=['https://www.data.gouv.fr/api/1/datasets/r/b3f5eb5a-002b-4394-af78-83ba9da1dace'];
const FEED_KEY='https://mb.local/feed.zip', DATA_CACHE='mb-data';
const REDUCED=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- utilitaires ----------
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ic=(n,s)=>'<svg class="i" aria-hidden="true"'+(s?' style="'+s+'"':'')+'><use href="#i-'+n+'"/></svg>';
function fmt(sec){ const s=((Math.round(sec)%86400)+86400)%86400; return pad(Math.floor(s/3600))+':'+pad(Math.floor(s%3600/60)); }
const mins=sec=>Math.max(1,Math.round(sec/60));
function durStr(sec){ const m=Math.round(sec/60); return m>=60?Math.floor(m/60)+' h '+pad(m%60):m+' min'; }
function distStr(m){ return m<1000?Math.round(m/10)*10+' m':(m/1000).toFixed(1).replace('.',',')+' km'; }
const ymdOfDate=d=>d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate());
const dateOfYmd=y=>new Date(+y.slice(0,4),+y.slice(4,6)-1,+y.slice(6,8));
const fmtYmd=y=>y.slice(6,8)+'/'+y.slice(4,6)+'/'+y.slice(0,4);
const sod=d=>{const x=new Date(d);x.setHours(0,0,0,0);return x;};
const sameDay=(a,b)=>a.toDateString()===b.toDateString();
const nowSecOf=()=>{const n=new Date();return n.getHours()*3600+n.getMinutes()*60+n.getSeconds();};
const FR_D=['dim.','lun.','mar.','mer.','jeu.','ven.','sam.'];
const FR_M=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
function lsGet(k,def){ try{ const v=localStorage.getItem(k); return v==null?def:JSON.parse(v); }catch(e){ return def; } }
function lsSet(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
const isDark=()=>document.documentElement.dataset.theme==='dark';

// couleurs des lignes : texte lisible calculé si le flux n'en fournit pas (ou s'il est illisible)
const PALETTE=['#c8472b','#1f7a8c','#2a9d8f','#b8760f','#7b4fa3','#3d8b37','#c23a58','#335c81','#a4661f','#0f8b8d'];
function lum(hex){ const n=parseInt(hex.slice(1),16), f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4);}; return .2126*f(n>>16&255)+.7152*f(n>>8&255)+.0722*f(n&255); }
const contrast=(a,b)=>{ const x=lum(a),y=lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
function routeColor(r){ if(r.color) return r.color; let h=0; for(const c of (r.short||'?')) h=(h*31+c.charCodeAt(0))>>>0; return PALETTE[h%PALETTE.length]; }
function routeInk(r){ const c=routeColor(r); if(r.text&&contrast(c,r.text)>=3) return r.text; return contrast(c,'#ffffff')>=contrast(c,'#16131c')?'#ffffff':'#16131c'; }
const badge=r=>'<span class="line" style="--c:'+routeColor(r)+';--ct:'+routeInk(r)+'">'+esc(r.short)+'</span>';
