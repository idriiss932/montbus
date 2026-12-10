/* Montauban en bus — moteur GTFS + calcul d'itinéraires (Connection Scan Algorithm).
 * Aucune dépendance. Tourne dans un Web Worker (voir app.js) ou, à défaut, sur le fil principal. */
(function(root){
'use strict';
const BUF = 45;             // marge de correspondance (s)
const WALK_SPEED = 1.2;     // m/s
const DETOUR = 1.3;         // facteur « à vol d'oiseau » -> distance réelle
const ACCESS_RADIUS = 1000; // m, marche max départ/arrivée
const FOOT_RADIUS = 300;    // m, correspondances à pied entre arrêts
const DAY = 86400;
const DAY_MIN = -1800, DAY_MAX = DAY + 8*3600;   // fenêtre de connexions retenues autour du jour demandé

function norm(s){ return (s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); }

// ---------- CSV ----------
function splitLine(line){
  if(line.indexOf('"')<0) return line.split(',');
  const out=[]; let f='', q=false;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(q){ if(c==='"'){ if(line[i+1]==='"'){f+='"';i++;} else q=false; } else f+=c; }
    else if(c==='"') q=true;
    else if(c===','){ out.push(f); f=''; }
    else f+=c;
  }
  out.push(f); return out;
}
// Parcourt un CSV ligne à ligne sans construire de gros tableaux. fn(valeurs) ; renvoie l'index des colonnes.
function scan(text, fn){
  if(!text) return {};
  const n=text.length; let e=text.indexOf('\n'); if(e<0) e=n;
  let hl=text.slice(0,e); if(hl.charCodeAt(0)===0xFEFF) hl=hl.slice(1); if(hl.charCodeAt(hl.length-1)===13) hl=hl.slice(0,-1);
  const idx={}; splitLine(hl).forEach((h,i)=>{ h=h.trim(); if(!(h in idx)) idx[h]=i; });
  let p=e+1;
  while(p<n){
    let q=text.indexOf('\n',p); if(q<0) q=n;
    let l=text.slice(p,q); p=q+1;
    if(l.charCodeAt(l.length-1)===13) l=l.slice(0,-1);
    if(!l) continue;
    if(l.indexOf('"')>=0){            // champ entre guillemets contenant un saut de ligne : on recolle les lignes
      let quotes=0; for(let i=0;i<l.length;i++) if(l.charCodeAt(i)===34) quotes++;
      while(quotes%2===1&&p<n){
        let q2=text.indexOf('\n',p); if(q2<0) q2=n;
        let more=text.slice(p,q2); p=q2+1; if(more.charCodeAt(more.length-1)===13) more=more.slice(0,-1);
        l+='\n'+more; for(let i=0;i<more.length;i++) if(more.charCodeAt(i)===34) quotes++;
      }
    }
    fn(splitLine(l),idx);
  }
  return idx;
}
// Petite table -> tableau d'objets (fichiers de taille raisonnable uniquement)
function table(text){ const rows=[]; let H=null; scan(text,(v,idx)=>{ if(!H) H=Object.keys(idx).map(k=>[k,idx[k]]); const o={}; for(const [k,i] of H) o[k]=v[i]===undefined?'':v[i]; rows.push(o); }); return rows; }
function parseTime(t){
  if(!t) return -1; const p=t.trim().split(':'); if(p.length<2) return -1;
  const s=(+p[0])*3600+(+p[1])*60+(+(p[2]||0)); return isNaN(s)?-1:s;
}

// ---------- Décompression : natif si possible, sinon inflate en JS ----------
const LBASE=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
const LEXT=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
const DBASE=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
const DEXT=[0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
const CLORD=[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
function huff(lengths,n){
  const count=new Uint16Array(16), symbol=new Uint16Array(n), offs=new Uint16Array(16);
  for(let i=0;i<n;i++) count[lengths[i]]++;
  for(let l=1;l<15;l++) offs[l+1]=offs[l]+count[l];
  for(let i=0;i<n;i++) if(lengths[i]) symbol[offs[lengths[i]]++]=i;
  return {count,symbol};
}
let FIXED=null;
function inflateRaw(src,usize){
  const out=new Uint8Array(usize); let pos=0,o=0,bb=0,bc=0;
  function bits(n){
    let v=bb; while(bc<n){ if(pos>=src.length) throw new Error('ZIP tronqué'); v|=src[pos++]<<bc; bc+=8; }
    bb=v>>>n; bc-=n; return v&((1<<n)-1);
  }
  function dec(h){
    let code=0,first=0,index=0;
    for(let len=1;len<=15;len++){
      code|=bits(1); const c=h.count[len];
      if(code-c<first) return h.symbol[index+(code-first)];
      index+=c; first=(first+c)<<1; code<<=1;
    }
    throw new Error('Code ZIP invalide');
  }
  function codes(lc,dc){
    for(;;){
      let s=dec(lc);
      if(s<256){ if(o>=usize) throw new Error('ZIP trop long'); out[o++]=s; }
      else if(s===256) return;
      else {
        s-=257; if(s>=29) throw new Error('Code ZIP invalide');
        const len=LBASE[s]+bits(LEXT[s]); const ds=dec(dc); if(ds>=30) throw new Error('Code ZIP invalide');
        const dist=DBASE[ds]+bits(DEXT[ds]); if(dist>o||o+len>usize) throw new Error('ZIP corrompu');
        for(let i=0;i<len;i++){ out[o]=out[o-dist]; o++; }
      }
    }
  }
  let last;
  do{
    last=bits(1); const type=bits(2);
    if(type===0){
      bb=0; bc=0; const len=src[pos]|(src[pos+1]<<8); pos+=4;
      if(o+len>usize||pos+len>src.length) throw new Error('ZIP corrompu');
      out.set(src.subarray(pos,pos+len),o); pos+=len; o+=len;
    } else if(type===1){
      if(!FIXED){
        const l=new Uint8Array(288); for(let i=0;i<288;i++) l[i]=i<144?8:i<256?9:i<280?7:8;
        const d=new Uint8Array(30).fill(5); FIXED={lc:huff(l,288),dc:huff(d,30)};
      }
      codes(FIXED.lc,FIXED.dc);
    } else if(type===2){
      const nlen=bits(5)+257, ndist=bits(5)+1, ncode=bits(4)+4;
      const lengths=new Uint8Array(320);
      for(let i=0;i<ncode;i++) lengths[CLORD[i]]=bits(3);
      const clh=huff(lengths.subarray(0,19),19);
      const ll=new Uint8Array(nlen+ndist); let i=0;
      while(i<nlen+ndist){
        const s=dec(clh);
        if(s<16) ll[i++]=s;
        else {
          let prev=0,rep;
          if(s===16){ if(i===0) throw new Error('ZIP corrompu'); prev=ll[i-1]; rep=3+bits(2); }
          else if(s===17) rep=3+bits(3); else rep=11+bits(7);
          if(i+rep>nlen+ndist) throw new Error('ZIP corrompu');
          while(rep--) ll[i++]=prev;
        }
      }
      codes(huff(ll.subarray(0,nlen),nlen),huff(ll.subarray(nlen),ndist));
    } else throw new Error('ZIP corrompu');
  } while(!last);
  return out;
}
async function inflate(data,usize){
  if(typeof DecompressionStream!=='undefined'){
    try{
      const ds=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(ds).arrayBuffer());
    }catch(e){ /* repli JS */ }
  }
  return inflateRaw(data,usize);
}
async function unzip(buf, wanted){
  const dv=new DataView(buf), u8=new Uint8Array(buf);
  let e=buf.byteLength-22;
  while(e>=0 && dv.getUint32(e,true)!==0x06054b50) e--;
  if(e<0) throw new Error('Fichier ZIP invalide');
  const n=dv.getUint16(e+10,true); let p=dv.getUint32(e+16,true);
  const entries={};
  for(let i=0;i<n;i++){
    if(dv.getUint32(p,true)!==0x02014b50) break;
    const method=dv.getUint16(p+10,true), csize=dv.getUint32(p+20,true), usize=dv.getUint32(p+24,true);
    const nlen=dv.getUint16(p+28,true), elen=dv.getUint16(p+30,true), clen=dv.getUint16(p+32,true), lho=dv.getUint32(p+42,true);
    const name=new TextDecoder().decode(u8.subarray(p+46,p+46+nlen));
    if(!/\/$/.test(name)) entries[name.split('/').pop()]={method,csize,usize,lho};
    p+=46+nlen+elen+clen;
  }
  const out={};
  for(const w of wanted){
    const en=entries[w]; if(!en) continue;
    const lnl=dv.getUint16(en.lho+26,true), lel=dv.getUint16(en.lho+28,true);
    const start=en.lho+30+lnl+lel;
    const data=u8.subarray(start,start+en.csize);
    let raw;
    if(en.method===0) raw=data;
    else if(en.method===8) raw=await inflate(data,en.usize);
    else throw new Error('Compression ZIP non gérée');
    out[w]=new TextDecoder('utf-8').decode(raw);
  }
  return out;
}

function distM(la1,lo1,la2,lo2){
  const x=(lo2-lo1)*Math.cos((la1+la2)*Math.PI/360), y=la2-la1;
  return Math.sqrt(x*x+y*y)*111320;
}
const walkSec = d => Math.round(d*DETOUR/WALK_SPEED);

// ---------- Chargement du flux ----------
// Les horaires de tous les voyages sont stockés à plat (CSR) : feed.ST/AR/DP/FL, trip.o = décalage, trip.n = nombre d'arrêts.
async function loadFeed(buf){
  const f=await unzip(buf,['stops.txt','routes.txt','trips.txt','stop_times.txt','calendar.txt','calendar_dates.txt','shapes.txt']);
  if(!f['stops.txt']||!f['trips.txt']||!f['stop_times.txt']) throw new Error('GTFS incomplet (stops / trips / stop_times manquants)');
  const feed={};
  feed.stops=[]; const sIdx=new Map();
  for(const r of table(f['stops.txt'])){
    const lat=parseFloat(r.stop_lat), lon=parseFloat(r.stop_lon);
    if(isNaN(lat)||isNaN(lon)) continue;
    if(r.location_type && r.location_type!=='0') continue; // ignore les stations parentes
    sIdx.set(r.stop_id,feed.stops.length);
    feed.stops.push({id:r.stop_id,name:r.stop_name||r.stop_id,lat,lon});
  }
  feed.routes=new Map();
  for(const r of table(f['routes.txt'])){
    const short=(r.route_short_name||'').trim()||(r.route_long_name||'').trim().split(/\s+/)[0]||r.route_id;
    const col=v=>/^#?[0-9a-f]{6}$/i.test((v||'').trim())?'#'+v.trim().replace('#',''):null;
    feed.routes.set(r.route_id,{id:r.route_id,short,long:r.route_long_name||'',color:col(r.route_color),text:col(r.route_text_color)});
  }
  feed.trips=[]; const tIdx=new Map();
  const skipRoutes=new Set();   // transport à la demande : sur réservation, pas dans le calcul d'itinéraire
  for(const [id,r] of feed.routes) if(/^(TAD|PMR)/i.test(r.short)||/^(TAD|PMR)/i.test(id)) skipRoutes.add(id);
  for(const r of table(f['trips.txt'])){
    if(skipRoutes.has(r.route_id)) continue;
    tIdx.set(r.trip_id,feed.trips.length);
    feed.trips.push({id:r.trip_id,route:r.route_id,service:r.service_id,headsign:r.trip_headsign||'',shape:r.shape_id||'',dir:(r.direction_id||''),o:0,n:0});
  }
  // stop_times -> à plat par voyage (6 entiers par arrêt)
  const tmp=new Array(feed.trips.length);
  scan(f['stop_times.txt'],(v,c)=>{
    const ti=tIdx.get(v[c.trip_id]); if(ti===undefined) return;
    const si=sIdx.get(v[c.stop_id]); if(si===undefined) return;
    let a=tmp[ti]; if(!a) a=tmp[ti]=[];
    a.push(+v[c.stop_sequence],si,parseTime(v[c.arrival_time]),parseTime(v[c.departure_time]),+(v[c.pickup_type]||0),+(v[c.drop_off_type]||0));
  });
  let total=0; for(const a of tmp) if(a) total+=a.length/6;
  const ST=new Int32Array(total), AR=new Int32Array(total), DP=new Int32Array(total), FL=new Uint8Array(total);
  let off=0;
  for(let ti=0;ti<tmp.length;ti++){
    const a=tmp[ti]; if(!a) continue; const n=a.length/6;
    let ord=null; for(let k=1;k<n;k++) if(a[k*6]<a[(k-1)*6]){ ord=Array.from({length:n},(_,i)=>i).sort((x,y)=>a[x*6]-a[y*6]); break; }
    for(let k=0;k<n;k++){
      const b=(ord?ord[k]:k)*6; let ar=a[b+2], de=a[b+3]; if(ar<0) ar=de; if(de<0) de=ar;
      ST[off+k]=a[b+1]; AR[off+k]=ar; DP[off+k]=de; FL[off+k]=(a[b+4]===1?1:0)|(a[b+5]===1?2:0);   // bit0 : pas de montée, bit1 : pas de descente
    }
    for(let k=0;k<n;k++) if(AR[off+k]<0){     // interpolation des horaires manquants
      let p=k-1; while(p>=0&&AR[off+p]<0) p--; let q=k+1; while(q<n&&AR[off+q]<0) q++;
      if(p>=0&&q<n){ const v=DP[off+p]+Math.round((AR[off+q]-DP[off+p])*(k-p)/(q-p)); AR[off+k]=DP[off+k]=v; }
    }
    const tr=feed.trips[ti]; tr.o=off; tr.n=n; off+=n;
    if(!tr.headsign) tr.headsign=feed.stops[ST[tr.o+n-1]].name;
  }
  feed.ST=ST; feed.AR=AR; feed.DP=DP; feed.FL=FL;
  feed.tripsByService=new Map(); feed.tripsByRoute=new Map();
  feed.trips.forEach((t,i)=>{
    if(t.n<2) return;
    let l=feed.tripsByService.get(t.service); if(!l){l=[];feed.tripsByService.set(t.service,l);} l.push(i);
    l=feed.tripsByRoute.get(t.route); if(!l){l=[];feed.tripsByRoute.set(t.route,l);} l.push(i);
  });
  feed._shapesTxt=f['shapes.txt']||'';
  feed.calendar=table(f['calendar.txt']);
  feed.calDates=new Map();
  for(const r of table(f['calendar_dates.txt'])){ let l=feed.calDates.get(r.date); if(!l){l=[];feed.calDates.set(r.date,l);} l.push(r); }
  // plage de validité
  let mn='99999999', mx='00000000';
  for(const c of feed.calendar){ if(c.start_date<mn) mn=c.start_date; if(c.end_date>mx) mx=c.end_date; }
  for(const [d,l] of feed.calDates){ if(l.some(x=>x.exception_type==='1')){ if(d<mn) mn=d; if(d>mx) mx=d; } }
  feed.validFrom=mn; feed.validTo=mx;
  // voisins à pied
  const n=feed.stops.length; feed.foot=Array.from({length:n},()=>[]);
  for(let i=0;i<n;i++) for(let j=i+1;j<n;j++){
    const a=feed.stops[i], b=feed.stops[j];
    if(Math.abs(a.lat-b.lat)>0.004||Math.abs(a.lon-b.lon)>0.006) continue;
    const d=distM(a.lat,a.lon,b.lat,b.lon);
    if(d<=FOOT_RADIUS){ const s=walkSec(d); feed.foot[i].push({s:j,sec:s}); feed.foot[j].push({s:i,sec:s}); }
  }
  // groupes d'arrêts par nom
  const g=new Map();
  feed.stops.forEach((s,i)=>{ const k=norm(s.name); let o=g.get(k); if(!o){o={name:s.name,ids:[],lat:0,lon:0,key:k};g.set(k,o);} o.ids.push(i); o.lat+=s.lat; o.lon+=s.lon; });
  feed.groups=[...g.values()].map(o=>({...o,lat:o.lat/o.ids.length,lon:o.lon/o.ids.length}));
  feed._days=[];
  return feed;
}

// ---------- Calendrier ----------
function ymdToDate(y){ return new Date(Date.UTC(+y.slice(0,4),+y.slice(4,6)-1,+y.slice(6,8))); }
function addDays(y,n){ const d=ymdToDate(y); d.setUTCDate(d.getUTCDate()+n); return d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,'0')+String(d.getUTCDate()).padStart(2,'0'); }
const DOW=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
function activeServices(feed,ymd){
  const set=new Set(); const dow=DOW[ymdToDate(ymd).getUTCDay()];
  for(const c of feed.calendar) if(c.start_date<=ymd&&ymd<=c.end_date&&c[dow]==='1') set.add(c.service_id);
  for(const r of (feed.calDates.get(ymd)||[])){ if(r.exception_type==='1') set.add(r.service_id); else if(r.exception_type==='2') set.delete(r.service_id); }
  return set;
}

// ---------- Connexions du jour (J-1, J, J+1), triées par départ ----------
function buildDay(feed,ymd){
  const hit=feed._days.find(d=>d.ymd===ymd); if(hit) return hit;
  const F=[],T=[],D=[],A=[],I=[],S=[],instTrip=[],instShift=[];
  const {ST,AR,DP,FL}=feed;
  for(const s of [-1,0,1]){
    const act=activeServices(feed,addDays(ymd,s)); const sh=s*DAY;
    for(const sv of act){
      const list=feed.tripsByService.get(sv); if(!list) continue;
      for(const ti of list){
        const tr=feed.trips[ti]; let inst=-1;
        for(let k=0;k<tr.n-1;k++){
          const a=tr.o+k;
          if((FL[a]&1)||(FL[a+1]&2)) continue;
          const dp=DP[a]+sh, ar=AR[a+1]+sh;
          if(dp<DAY_MIN||dp>DAY_MAX) continue;
          if(inst<0){ inst=instTrip.length; instTrip.push(ti); instShift.push(sh); }
          F.push(ST[a]); T.push(ST[a+1]); D.push(dp); A.push(ar); I.push(inst); S.push(k);
        }
      }
    }
  }
  const n=F.length, ord=new Int32Array(n);
  // tri par comptage sur l'heure de départ (beaucoup plus rapide qu'un tri par comparaison)
  const cnt=new Int32Array(DAY_MAX-DAY_MIN+2);
  for(let i=0;i<n;i++) cnt[D[i]-DAY_MIN+1]++;
  for(let i=1;i<cnt.length;i++) cnt[i]+=cnt[i-1];
  for(let i=0;i<n;i++) ord[cnt[D[i]-DAY_MIN]++]=i;
  const day={ymd,n,from:new Int32Array(n),to:new Int32Array(n),dep:new Int32Array(n),arr:new Int32Array(n),inst:new Int32Array(n),seq:new Int32Array(n),instTrip,instShift};
  for(let i=0;i<n;i++){ const o=ord[i]; day.from[i]=F[o]; day.to[i]=T[o]; day.dep[i]=D[o]; day.arr[i]=A[o]; day.inst[i]=I[o]; day.seq[i]=S[o]; }
  feed._days.unshift(day); if(feed._days.length>3) feed._days.pop();
  return day;
}

function nearStops(feed,lat,lon,radius){
  const out=[];
  for(let i=0;i<feed.stops.length;i++){
    const s=feed.stops[i]; if(Math.abs(s.lat-lat)>0.012||Math.abs(s.lon-lon)>0.018) continue;
    const d=distM(lat,lon,s.lat,s.lon); if(d<=radius) out.push({s:i,d,sec:walkSec(d)});
  }
  return out;
}
// point = {lat,lon} (adresse : marche jusqu'aux arrêts proches) ou {stopIdxs:[…]} (arrêt choisi : aucune marche)
function endpoints(feed,p){
  const ids=p.stopIdxs||(p.stopIdx!==undefined?[p.stopIdx]:null);
  return ids?ids.map(s=>({s,d:0,sec:0})):nearStops(feed,p.lat,p.lon,ACCESS_RADIUS);
}

// ---------- Connection Scan Algorithm ----------
function plan(feed,day,o,d,startT,maxRides){
  const nS=feed.stops.length;
  const acc=endpoints(feed,o), eg=endpoints(feed,d);
  if(!acc.length||!eg.length) return null;
  const egr=new Int32Array(nS).fill(-1);
  for(const e of eg) egr[e.s]=e.sec;
  const arrT=new Float64Array(nS).fill(Infinity), labels=new Array(nS);
  let bestFinal=Infinity, bestLab=null, bestEg=0;
  function setLabel(s,lab){
    const cur=labels[s];
    if(lab.t<arrT[s]||(lab.t===arrT[s]&&cur&&lab.rides<cur.rides)){
      arrT[s]=lab.t; labels[s]=lab;
      if(egr[s]>=0){ const fin=lab.t+egr[s]; if(fin<bestFinal||(fin===bestFinal&&bestLab&&lab.rides<bestLab.rides)){bestFinal=fin;bestLab=lab;bestEg=egr[s];} }
      return true;
    }
    return false;
  }
  for(const a of acc) setLabel(a.s,{t:startT+a.sec,rides:0,kind:'access',stop:a.s,walkSec:a.sec,walkD:a.d,prev:null});
  // première connexion avec dep >= startT
  let lo=0,hi=day.n; while(lo<hi){ const m=(lo+hi)>>1; if(day.dep[m]<startT) lo=m+1; else hi=m; }
  const board=new Array(day.instTrip.length);
  for(let c=lo;c<day.n;c++){
    if(day.dep[c]>=bestFinal) break;
    const ti=day.inst[c]; let b=board[ti];
    if(!b){
      const l=labels[day.from[c]];
      if(l&&l.rides<maxRides&&(l.kind==='access'?l.t:l.t+BUF)<=day.dep[c]){ b={label:l,conn:c}; board[ti]=b; }
    }
    if(!b) continue;
    const to=day.to[c], at=day.arr[c];
    if(at<arrT[to]||(at===arrT[to]&&labels[to]&&b.label.rides+1<labels[to].rides)){
      const lab={t:at,rides:b.label.rides+1,kind:'ride',stop:to,prev:b.label,boardConn:b.conn,exitConn:c};
      if(setLabel(to,lab)){
        for(const nb of feed.foot[to]){
          setLabel(nb.s,{t:at+nb.sec,rides:lab.rides,kind:'walk',stop:nb.s,prev:lab,walkSec:nb.sec});
        }
      }
    }
  }
  if(!bestLab) return null;
  return build(feed,day,bestLab,bestEg,d,bestFinal);
}

function build(feed,day,fin,egSec,d,arrive){
  const legs=[];
  if(egSec>0){
    const last=feed.stops[fin.stop];
    legs.unshift({type:'walk',kind:'egress',sec:egSec,dist:Math.round(distM(last.lat,last.lon,d.lat,d.lon)),from:fin.stop});
  }
  let lab=fin;
  while(lab){
    if(lab.kind==='ride'){
      const b=lab.boardConn,e=lab.exitConn,inst=day.inst[b],tr=feed.trips[day.instTrip[inst]],sh=day.instShift[inst];
      const stops=[],times=[];
      for(let k=day.seq[b];k<=day.seq[e]+1;k++){ stops.push(feed.ST[tr.o+k]); times.push(feed.AR[tr.o+k]+sh); }
      times[0]=day.dep[b];
      legs.unshift({type:'ride',route:feed.routes.get(tr.route)||{short:'?',color:null,text:null},headsign:tr.headsign,from:day.from[b],to:lab.stop,dep:day.dep[b],arr:lab.t,stops,times,boardConn:b});
      lab=lab.prev;
    } else if(lab.kind==='walk'){
      legs.unshift({type:'walk',kind:'transfer',sec:lab.walkSec,from:lab.prev.stop,to:lab.stop,dist:Math.round(lab.walkSec*WALK_SPEED/DETOUR)});
      lab=lab.prev;
    } else {
      if(lab.walkSec>0) legs.unshift({type:'walk',kind:'access',sec:lab.walkSec,dist:Math.round(lab.walkD),to:lab.stop});
      lab=null;
    }
  }
  const rides=legs.filter(l=>l.type==='ride');
  const firstAcc=legs[0].type==='walk'&&legs[0].kind==='access'?legs[0].sec:0;
  return {legs,rides:rides.length,leave:rides[0].dep-firstAcc,arrive,depFirst:rides[0].dep};
}

function prune(out){
  // élagage : correspondances inutiles et solutions dominées
  let res=out.filter(B=>!(B.rides>=2&&out.some(A=>A.rides<B.rides&&A.leave>=B.leave-300&&A.arrive<=B.arrive+300)));
  res=res.filter(B=>!res.some(A=>A!==B&&A.leave>=B.leave&&A.arrive<=B.arrive&&A.rides<=B.rides&&(A.leave>B.leave||A.arrive<B.arrive||A.rides<B.rides)));
  res.sort((a,b)=>a.leave-b.leave||a.arrive-b.arrive);
  return res;
}
const keyOf=j=>j.legs.filter(l=>l.type==='ride').map(l=>l.boardConn).join('-');

// « Partir à » : trajets successifs à partir de startSec
function search(feed,ymd,o,d,startSec,iter){
  const day=buildDay(feed,ymd);
  const out=[],seen=new Set(); let t=startSec;
  for(let i=0;i<(iter||4);i++){
    const cands=[plan(feed,day,o,d,t,1),plan(feed,day,o,d,t,9)].filter(Boolean);
    if(!cands.length) break;
    for(const j of cands){ const k=keyOf(j); if(!seen.has(k)){seen.add(k);out.push(j);} }
    const nt=Math.max(...cands.map(j=>j.leave))+60; t=Math.max(t+60,nt);
  }
  return prune(out);
}

// « Arriver avant » : dernier départ qui arrive à temps (recherche dichotomique), puis les départs voisins
function searchArrive(feed,ymd,o,d,target){
  const day=buildDay(feed,ymd);
  let lo=Math.max(0,target-4*3600), hi=target, best=null;
  const first=plan(feed,day,o,d,lo,9);
  if(!first||first.arrive>target) return [];
  best=first;
  while(hi-lo>30){
    const mid=(lo+hi)>>1, j=plan(feed,day,o,d,mid,9);
    if(j&&j.arrive<=target){ best=j; lo=Math.max(mid,j.leave); } else hi=mid;
  }
  const start=Math.max(0,best.leave-40*60);
  const out=search(feed,ymd,o,d,start,10).filter(j=>j.arrive<=target);
  if(!out.some(j=>keyOf(j)===keyOf(best))){ out.push(best); out.sort((a,b)=>a.leave-b.leave||a.arrive-b.arrive); }
  return out.slice(-3);
}

function departures(feed,ymd,stopIdxs,fromSec,limit){
  const day=buildDay(feed,ymd); const set=new Set(stopIdxs); const out=[];
  let lo=0,hi=day.n; while(lo<hi){ const m=(lo+hi)>>1; if(day.dep[m]<fromSec) lo=m+1; else hi=m; }
  for(let c=lo;c<day.n&&out.length<limit;c++){
    if(!set.has(day.from[c])) continue;
    const tr=feed.trips[day.instTrip[day.inst[c]]];
    out.push({stop:day.from[c],dep:day.dep[c],rid:tr.route,route:feed.routes.get(tr.route)||{short:'?',color:null,text:null},headsign:tr.headsign});
  }
  return out;
}

function searchStops(feed,q,limit){
  const toks=norm(q).split(' ').filter(Boolean); if(!toks.length) return [];
  const res=[];
  for(const g of feed.groups){
    if(toks.every(t=>g.key.includes(t))) res.push({g,score:(g.key.startsWith(toks[0])?0:1)+g.key.length/100});
  }
  res.sort((a,b)=>a.score-b.score);
  return res.slice(0,limit||5).map(r=>r.g);
}

// ---------- Lignes : liste, tracé, fiche horaire ----------
function lines(feed){
  const out=[];
  for(const [id,r] of feed.routes){ const l=feed.tripsByRoute.get(id); if(l&&l.length) out.push({id,short:r.short,long:r.long,color:r.color,text:r.text,n:l.length}); }
  const rank=s=>/^[A-Z]$/.test(s)?0:/^\d+$/.test(s)?1:2;
  out.sort((a,b)=>rank(a.short)-rank(b.short)||a.short.localeCompare(b.short,'fr',{numeric:true}));
  return out;
}
function shapePts(feed,id){
  if(!id) return null;
  if(!feed._shapes){
    const tmp=new Map();
    scan(feed._shapesTxt,(v,c)=>{
      if(c.shape_id===undefined||c.shape_pt_lat===undefined) return;
      const sid=v[c.shape_id]; let a=tmp.get(sid); if(!a){a=[];tmp.set(sid,a);}
      a.push([c.shape_pt_sequence!==undefined?+v[c.shape_pt_sequence]:a.length,+v[c.shape_pt_lon],+v[c.shape_pt_lat]]);
    });
    feed._shapes=new Map();
    for(const [sid,a] of tmp){ a.sort((x,y)=>x[0]-y[0]); feed._shapes.set(sid,a.map(p=>[p[1],p[2]])); }
    feed._shapesTxt='';
  }
  return feed._shapes.get(id)||null;
}
const tripStops=(feed,tr)=>Array.from(feed.ST.subarray(tr.o,tr.o+tr.n));
function lineDetail(feed,routeId,ymd){
  const idxs=feed.tripsByRoute.get(routeId)||[]; const active=activeServices(feed,ymd);
  const byDir=new Map();
  // Sens : direction_id s'il distingue vraiment deux sens, sinon déduit de l'ordre des arrêts du parcours le plus fréquent
  const dv=new Set(idxs.map(ti=>feed.trips[ti].dir).filter(x=>x!==''));
  let keyOf;
  if(dv.size>=2||!idxs.length) keyOf=ti=>feed.trips[ti].dir;
  else{
    const cnt=new Map();
    for(const ti of idxs){ const sg=tripStops(feed,feed.trips[ti]).join(','); const c=cnt.get(sg); if(c) c.n++; else cnt.set(sg,{n:1,ti}); }
    let ref=null; for(const c of cnt.values()) if(!ref||c.n>ref.n) ref=c;
    const rt=feed.trips[ref.ti], pos=new Map();
    tripStops(feed,rt).forEach((st,i)=>{ const k=norm(feed.stops[st].name); if(!pos.has(k)) pos.set(k,i); });
    keyOf=ti=>{
      const tr=feed.trips[ti], ps=[];
      for(let k=0;k<tr.n;k++){ const q=pos.get(norm(feed.stops[feed.ST[tr.o+k]].name)); if(q!==undefined) ps.push(q); }
      if(ps.length>=2) return ps[ps.length-1]>=ps[0]?'0':'1';
      return (!tr.headsign||tr.headsign===rt.headsign)?'0':'1';
    };
  }
  for(const ti of idxs){
    const tr=feed.trips[ti]; const key=keyOf(ti);
    let d=byDir.get(key); if(!d){ d={key,trips:[],pat:new Map()}; byDir.set(key,d); }
    d.trips.push(ti); const sig=tripStops(feed,tr).join(','); let p=d.pat.get(sig); if(!p){ p={n:0,ti}; d.pat.set(sig,p); } p.n++;
  }
  const dirs=[];
  for(const d of byDir.values()){
    let main=null; for(const p of d.pat.values()) if(!main||p.n>main.n) main=p;
    const mt=feed.trips[main.ti], mStops=tripStops(feed,mt);
    const act=d.trips.filter(ti=>active.has(feed.trips[ti].service)).sort((a,b)=>feed.DP[feed.trips[a].o]-feed.DP[feed.trips[b].o]);
    // lignes du tableau : arrêts du parcours principal + variantes insérées à leur place
    const rows=mStops.slice();
    const seen=new Map(); for(const ti of act){ const sig=tripStops(feed,feed.trips[ti]).join(','); let p=seen.get(sig); if(!p){ p={n:0,ti}; seen.set(sig,p); } p.n++; }
    for(const p of [...seen.values()].sort((a,b)=>b.n-a.n)){
      const tr=feed.trips[p.ti]; let last=-1;
      for(let k=0;k<tr.n;k++){ const s=feed.ST[tr.o+k], at=rows.indexOf(s); if(at>=0) last=at; else { rows.splice(last+1,0,s); last++; } }
    }
    const rowIdx=new Map(); rows.forEach((s,i)=>{ if(!rowIdx.has(s)) rowIdx.set(s,i); });
    let cols=act.map(ti=>{
      const tr=feed.trips[ti]; const t=new Array(rows.length).fill(null);
      for(let k=0;k<tr.n;k++){ const r=rowIdx.get(feed.ST[tr.o+k]); if(r!==undefined&&t[r]===null) t[r]=(k===tr.n-1?feed.AR[tr.o+k]:feed.DP[tr.o+k]); }
      return {ti,t};
    });
    const keep=rows.map((_,i)=>cols.some(c=>c.t[i]!==null));
    const rowsK=rows.filter((_,i)=>keep[i]);
    cols=cols.map(c=>({t:c.t.filter((_,i)=>keep[i])}));
    const shape=shapePts(feed,mt.shape);
    const mapStops=[...new Set(d.trips.flatMap(ti=>tripStops(feed,feed.trips[ti])))];
    dirs.push({key:d.key,label:mt.headsign,from:feed.stops[mStops[0]].name,to:feed.stops[mStops[mStops.length-1]].name,rows:rowsK,cols,shape,
      mainLine:mStops.map(s=>[feed.stops[s].lon,feed.stops[s].lat]),mapStops,nTrips:d.trips.length});
  }
  dirs.sort((a,b)=>String(a.key).localeCompare(String(b.key)));
  return {dirs};
}

function summary(feed){
  return {
    stops:feed.stops.map(s=>({name:s.name,lat:s.lat,lon:s.lon})),
    groups:feed.groups.map(g=>({name:g.name,key:g.key,ids:g.ids,lat:g.lat,lon:g.lon})),
    lines:lines(feed), validFrom:feed.validFrom, validTo:feed.validTo, nTrips:feed.trips.length
  };
}

// Service à appeler par messages (Worker) ou directement (repli) : garde le flux chargé en mémoire.
function makeService(){
  let feed=null;
  const ops={
    async load(buf){ feed=await loadFeed(buf); return summary(feed); },
    search:(ymd,o,d,startSec,iter)=>search(feed,ymd,o,d,startSec,iter),
    searchArrive:(ymd,o,d,target)=>searchArrive(feed,ymd,o,d,target),
    departures:(ymd,ids,fromSec,limit)=>departures(feed,ymd,ids,fromSec,limit),
    lineDetail:(routeId,ymd)=>lineDetail(feed,routeId,ymd)
  };
  return { call(op,args){
    if(!ops[op]) throw new Error('Opération inconnue : '+op);
    if(op!=='load'&&!feed) throw new Error('Horaires non chargés');
    return ops[op](...(args||[]));
  } };
}

root.Engine={loadFeed,summary,makeService,buildDay,plan,search,searchArrive,departures,searchStops,lines,lineDetail,shapePts,distM,walkSec,norm,inflateRaw,unzip,parseTime,table,scan,ACCESS_RADIUS,WALK_SPEED,DETOUR};
})(typeof window!=='undefined'?window:globalThis);
