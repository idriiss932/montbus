
(function(root){
'use strict';
const BUF = 45;            // marge de correspondance (s)
const WALK_SPEED = 1.2;    // m/s
const DETOUR = 1.3;        // facteur "à vol d'oiseau" -> distance réelle
const ACCESS_RADIUS = 1000;// m, marche max départ/arrivée
const FOOT_RADIUS = 300;   // m, correspondances à pied entre arrêts
const DAY = 86400;

function norm(s){ return (s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); }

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
function table(text){
  if(!text) return [];
  const lines=text.split('\n');
  const hdr=splitLine(lines[0].replace(/\r$/,'').replace(/^﻿/,'')).map(h=>h.trim());
  const rows=[];
  for(let i=1;i<lines.length;i++){
    let l=lines[i]; if(l.charCodeAt(l.length-1)===13) l=l.slice(0,-1);
    if(!l) continue;
    const v=splitLine(l); const o={};
    for(let k=0;k<hdr.length;k++) o[hdr[k]]=v[k]===undefined?'':v[k];
    rows.push(o);
  }
  return rows;
}
function parseTime(t){
  if(!t) return -1; const p=t.trim().split(':'); if(p.length<2) return -1;
  return (+p[0])*3600+(+p[1])*60+(+(p[2]||0));
}

// ---------- ZIP minimal (central directory + deflate-raw natif) ----------
async function unzip(buf, wanted){
  const dv=new DataView(buf), u8=new Uint8Array(buf);
  let e=buf.byteLength-22;
  while(e>=0 && dv.getUint32(e,true)!==0x06054b50) e--;
  if(e<0) throw new Error('Fichier ZIP invalide');
  const n=dv.getUint16(e+10,true); let p=dv.getUint32(e+16,true);
  const entries={};
  for(let i=0;i<n;i++){
    if(dv.getUint32(p,true)!==0x02014b50) break;
    const method=dv.getUint16(p+10,true), csize=dv.getUint32(p+20,true);
    const nlen=dv.getUint16(p+28,true), elen=dv.getUint16(p+30,true), clen=dv.getUint16(p+32,true), lho=dv.getUint32(p+42,true);
    const name=new TextDecoder().decode(u8.subarray(p+46,p+46+nlen));
    entries[name.split('/').pop()]={method,csize,lho};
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
    else if(en.method===8){
      const ds=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      raw=new Uint8Array(await new Response(ds).arrayBuffer());
    } else throw new Error('Compression ZIP non gérée');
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
async function loadFeed(buf){
  const f=await unzip(buf,['stops.txt','routes.txt','trips.txt','stop_times.txt','calendar.txt','calendar_dates.txt','shapes.txt']);
  if(!f['stops.txt']||!f['trips.txt']||!f['stop_times.txt']) throw new Error('GTFS incomplet (stops/trips/stop_times manquants)');
  const feed={};
  feed.stops=[]; const sIdx=new Map();
  for(const r of table(f['stops.txt'])){
    const lat=parseFloat(r.stop_lat), lon=parseFloat(r.stop_lon);
    if(isNaN(lat)||isNaN(lon)) continue;
    if(r.location_type && r.location_type!=='0') continue; // ignore stations parentes
    sIdx.set(r.stop_id,feed.stops.length);
    feed.stops.push({id:r.stop_id,name:r.stop_name,lat,lon});
  }
  feed.routes=new Map();
  for(const r of table(f['routes.txt'])){
    const short=(r.route_short_name||'').trim()||(r.route_long_name||'').trim().split(/\s+/)[0]||r.route_id;
    feed.routes.set(r.route_id,{id:r.route_id,short,long:r.route_long_name||'',color:r.route_color?('#'+r.route_color.replace('#','')):null,text:r.route_text_color?('#'+r.route_text_color.replace('#','')):null});
  }
  feed.trips=[]; const tIdx=new Map();
  const skipRoutes=new Set();   // transport à la demande : sur réservation, pas dans le calcul d'itinéraire
  for(const [id,r] of feed.routes) if(/^(TAD|PMR)/i.test(r.short)||/^(TAD|PMR)/i.test(id)) skipRoutes.add(id);
  for(const r of table(f['trips.txt'])){
    if(skipRoutes.has(r.route_id)) continue;
    tIdx.set(r.trip_id,feed.trips.length);
    feed.trips.push({id:r.trip_id,route:r.route_id,service:r.service_id,headsign:r.trip_headsign||'',shape:r.shape_id||'',dir:(r.direction_id||''),st:null});
  }
  // stop_times -> par trip
  const tmp=new Map();
  for(const r of table(f['stop_times.txt'])){
    const ti=tIdx.get(r.trip_id); const si=sIdx.get(r.stop_id);
    if(ti===undefined||si===undefined) continue;
    let a=tmp.get(ti); if(!a){a=[];tmp.set(ti,a);}
    a.push([+r.stop_sequence,si,parseTime(r.arrival_time),parseTime(r.departure_time),+(r.pickup_type||0),+(r.drop_off_type||0)]);
  }
  for(const [ti,a] of tmp){
    a.sort((x,y)=>x[0]-y[0]);
    const n=a.length, arr=new Int32Array(n), dep=new Int32Array(n), stops=new Int32Array(n), pu=new Uint8Array(n), doff=new Uint8Array(n);
    for(let k=0;k<n;k++){
      let ar=a[k][2], de=a[k][3]; if(ar<0) ar=de; if(de<0) de=ar;
      arr[k]=ar; dep[k]=de; stops[k]=a[k][1]; pu[k]=a[k][4]; doff[k]=a[k][5];
    }
    // interpolation des horaires manquants
    for(let k=0;k<n;k++) if(arr[k]<0){
      let p=k-1; while(p>=0&&arr[p]<0) p--; let q=k+1; while(q<n&&arr[q]<0) q++;
      if(p>=0&&q<n){ const v=dep[p]+Math.round((arr[q]-dep[p])*(k-p)/(q-p)); arr[k]=dep[k]=v; }
    }
    const tr=feed.trips[ti]; tr.n=n; tr.arr=arr; tr.dep=dep; tr.stops=stops; tr.pu=pu; tr.doff=doff;
    if(!tr.headsign && n) tr.headsign=feed.stops[stops[n-1]].name;
  }
  feed.tripsByService=new Map();
  feed.trips.forEach((t,i)=>{ if(!t.n||t.n<2) return; let l=feed.tripsByService.get(t.service); if(!l){l=[];feed.tripsByService.set(t.service,l);} l.push(i); });
  feed.tripsByRoute=new Map();
  feed.trips.forEach((t,i)=>{ if(!t.n||t.n<2) return; let l=feed.tripsByRoute.get(t.route); if(!l){l=[];feed.tripsByRoute.set(t.route,l);} l.push(i); });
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

// ---------- Connexions du jour (J-1, J, J+1) ----------
function buildDay(feed,ymd){
  if(feed._day&&feed._day.ymd===ymd) return feed._day;
  const F=[],T=[],D=[],A=[],I=[],S=[],instTrip=[],instShift=[];
  for(const s of [-1,0,1]){
    const act=activeServices(feed,addDays(ymd,s)); const sh=s*DAY;
    for(const sv of act){
      const list=feed.tripsByService.get(sv); if(!list) continue;
      for(const ti of list){
        const tr=feed.trips[ti]; let inst=-1;
        for(let k=0;k<tr.n-1;k++){
          if(tr.pu[k]===1||tr.doff[k+1]===1) continue;
          const dp=tr.dep[k]+sh, ar=tr.arr[k+1]+sh;
          if(dp<-1800||dp>DAY+8*3600) continue;
          if(inst<0){ inst=instTrip.length; instTrip.push(ti); instShift.push(sh); }
          F.push(tr.stops[k]); T.push(tr.stops[k+1]); D.push(dp); A.push(ar); I.push(inst); S.push(k);
        }
      }
    }
  }
  const n=F.length, ord=new Int32Array(n); for(let i=0;i<n;i++) ord[i]=i;
  ord.sort((a,b)=>D[a]-D[b]||A[a]-A[b]);
  const day={ymd,n,from:new Int32Array(n),to:new Int32Array(n),dep:new Int32Array(n),arr:new Int32Array(n),inst:new Int32Array(n),seq:new Int32Array(n),instTrip,instShift};
  for(let i=0;i<n;i++){ const o=ord[i]; day.from[i]=F[o]; day.to[i]=T[o]; day.dep[i]=D[o]; day.arr[i]=A[o]; day.inst[i]=I[o]; day.seq[i]=S[o]; }
  feed._day=day; return day;
}

function nearStops(feed,lat,lon,radius){
  const out=[];
  for(let i=0;i<feed.stops.length;i++){
    const s=feed.stops[i]; if(Math.abs(s.lat-lat)>0.012||Math.abs(s.lon-lon)>0.018) continue;
    const d=distM(lat,lon,s.lat,s.lon); if(d<=radius) out.push({s:i,d,sec:walkSec(d)});
  }
  return out;
}

// ---------- Connection Scan Algorithm ----------
function plan(feed,day,o,d,startT,maxRides){
  const nS=feed.stops.length;
  const acc=o.stopIdx!==undefined?[{s:o.stopIdx,d:0,sec:0}]:nearStops(feed,o.lat,o.lon,ACCESS_RADIUS);
  const egr=new Int32Array(nS).fill(-1);
  const eg=d.stopIdx!==undefined?[{s:d.stopIdx,d:0,sec:0}]:nearStops(feed,d.lat,d.lon,ACCESS_RADIUS);
  for(const e of eg) egr[e.s]=e.sec;
  if(!acc.length||!eg.length) return null;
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
  let egD=0;
  const lastStop=feed.stops[fin.stop];
  if(egSec>0){ egD=d.stopIdx!==undefined?0:distM(lastStop.lat,lastStop.lon,d.lat,d.lon); legs.unshift({type:'walk',kind:'egress',sec:egSec,dist:Math.round(egD),to:null,from:fin.stop}); }
  let lab=fin;
  while(lab){
    if(lab.kind==='ride'){
      const b=lab.boardConn,e=lab.exitConn,inst=day.inst[b],tr=feed.trips[day.instTrip[inst]];
      const stopsPassed=[]; for(let k=day.seq[b];k<=day.seq[e]+1;k++) stopsPassed.push(tr.stops[k]);
      legs.unshift({type:'ride',route:feed.routes.get(tr.route)||{short:'?',color:null},headsign:tr.headsign,from:day.from[b],to:lab.stop,dep:day.dep[b],arr:lab.t,stops:stopsPassed,boardConn:b});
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

function search(feed,ymd,o,d,startSec,iter){
  const day=buildDay(feed,ymd);
  const out=[],seen=new Set(); let t=startSec;
  for(let i=0;i<(iter||4);i++){
    const cands=[plan(feed,day,o,d,t,1),plan(feed,day,o,d,t,9)].filter(Boolean);
    if(!cands.length) break;
    for(const j of cands){ const k=j.legs.filter(l=>l.type==='ride').map(l=>l.boardConn).join('-'); if(!seen.has(k)){seen.add(k);out.push(j);} }
    const nt=Math.max(...cands.map(j=>j.leave))+60; t=Math.max(t+60,nt);
  }
  // élagage : correspondances inutiles et solutions dominées
  let res=out.filter(B=>!(B.rides>=2&&out.some(A=>A.rides<B.rides&&A.leave>=B.leave-300&&A.arrive<=B.arrive+300)));
  res=res.filter(B=>!res.some(A=>A!==B&&A.leave>=B.leave&&A.arrive<=B.arrive&&A.rides<=B.rides&&(A.leave>B.leave||A.arrive<B.arrive||A.rides<B.rides)));
  res.sort((a,b)=>a.leave-b.leave||a.arrive-b.arrive);
  return res;
}

function departures(feed,ymd,stopIdxs,fromSec,limit){
  const day=buildDay(feed,ymd); const set=new Set(stopIdxs); const out=[];
  let lo=0,hi=day.n; while(lo<hi){ const m=(lo+hi)>>1; if(day.dep[m]<fromSec) lo=m+1; else hi=m; }
  for(let c=lo;c<day.n&&out.length<limit;c++){
    if(!set.has(day.from[c])) continue;
    const tr=feed.trips[day.instTrip[day.inst[c]]];
    out.push({stop:day.from[c],dep:day.dep[c],route:feed.routes.get(tr.route)||{short:'?'},headsign:tr.headsign});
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
    feed._shapes=new Map(); const txt=feed._shapesTxt||'';
    if(txt){
      const ls=txt.split('\n'); const h=splitLine(ls[0].replace(/\r$/,'').replace(/^\uFEFF/,'')).map(x=>x.trim().replace(/^"|"$/g,''));
      const iI=h.indexOf('shape_id'),iLa=h.indexOf('shape_pt_lat'),iLo=h.indexOf('shape_pt_lon'),iS=h.indexOf('shape_pt_sequence');
      if(iI>=0&&iLa>=0&&iLo>=0){
        const tmp=new Map();
        for(let k=1;k<ls.length;k++){
          let l=ls[k]; if(!l) continue; if(l.charCodeAt(l.length-1)===13) l=l.slice(0,-1);
          const v=l.split(','); const sid=v[iI].replace(/^"|"$/g,''); let a=tmp.get(sid); if(!a){a=[];tmp.set(sid,a);}
          a.push([iS>=0?+v[iS]:a.length,+v[iLo],+v[iLa]]);
        }
        for(const [sid,a] of tmp){ a.sort((x,y)=>x[0]-y[0]); feed._shapes.set(sid,a.map(p=>[p[1],p[2]])); }
      }
    }
  }
  return feed._shapes.get(id)||null;
}
function lineDetail(feed,routeId,ymd){
  const idxs=feed.tripsByRoute.get(routeId)||[]; const active=activeServices(feed,ymd);
  const byDir=new Map();
  // Sens : direction_id s'il distingue vraiment deux sens, sinon déduit de l'ordre des arrêts
  const dv=new Set(idxs.map(ti=>feed.trips[ti].dir).filter(x=>x!==''));
  let keyOf;
  if(dv.size>=2) keyOf=ti=>feed.trips[ti].dir;
  else{
    const cnt=new Map();
    for(const ti of idxs){ const sg=feed.trips[ti].stops.join(','); const c=cnt.get(sg); if(c) c.n++; else cnt.set(sg,{n:1,ti}); }
    let ref=null; for(const c of cnt.values()) if(!ref||c.n>ref.n) ref=c;
    const rt=feed.trips[ref.ti], pos=new Map();
    Array.from(rt.stops).forEach((st,i)=>{ const k=norm(feed.stops[st].name); if(!pos.has(k)) pos.set(k,i); });
    keyOf=ti=>{
      const tr=feed.trips[ti], ps=[];
      for(let k=0;k<tr.n;k++){ const q=pos.get(norm(feed.stops[tr.stops[k]].name)); if(q!==undefined) ps.push(q); }
      if(ps.length>=2) return ps[ps.length-1]>=ps[0]?'0':'1';
      return (!tr.headsign||tr.headsign===rt.headsign)?'0':'1';
    };
  }
  for(const ti of idxs){
    const tr=feed.trips[ti]; const key=keyOf(ti);
    let d=byDir.get(key); if(!d){ d={key,trips:[],pat:new Map()}; byDir.set(key,d); }
    d.trips.push(ti); const sig=tr.stops.join(','); let p=d.pat.get(sig); if(!p){ p={n:0,ti}; d.pat.set(sig,p); } p.n++;
  }
  const dirs=[];
  for(const d of byDir.values()){
    let main=null; for(const p of d.pat.values()) if(!main||p.n>main.n) main=p;
    const mt=feed.trips[main.ti];
    const act=d.trips.filter(ti=>active.has(feed.trips[ti].service)).sort((a,b)=>feed.trips[a].dep[0]-feed.trips[b].dep[0]);
    // lignes du tableau : arrêts du parcours principal + variantes insérées à leur place
    const rows=Array.from(mt.stops);
    const seen=new Map(); for(const ti of act){ const sig=feed.trips[ti].stops.join(','); let p=seen.get(sig); if(!p){ p={n:0,ti}; seen.set(sig,p); } p.n++; }
    for(const p of [...seen.values()].sort((a,b)=>b.n-a.n)){
      const tr=feed.trips[p.ti]; let last=-1;
      for(let k=0;k<tr.n;k++){ const at=rows.indexOf(tr.stops[k]); if(at>=0) last=at; else { rows.splice(last+1,0,tr.stops[k]); last++; } }
    }
    const rowIdx=new Map(); rows.forEach((s,i)=>{ if(!rowIdx.has(s)) rowIdx.set(s,i); });
    let cols=act.map(ti=>{
      const tr=feed.trips[ti]; const t=new Array(rows.length).fill(null);
      for(let k=0;k<tr.n;k++){ const r=rowIdx.get(tr.stops[k]); if(r!==undefined&&t[r]===null) t[r]=(k===tr.n-1?tr.arr[k]:tr.dep[k]); }
      return {ti,t};
    });
    const keep=rows.map((_,i)=>cols.some(c=>c.t[i]!==null));
    const rowsK=rows.filter((_,i)=>keep[i]);
    cols=cols.map(c=>({ti:c.ti,t:c.t.filter((_,i)=>keep[i])}));
    const shape=shapePts(feed,mt.shape);
    const mapStops=[...new Set(d.trips.flatMap(ti=>Array.from(feed.trips[ti].stops)))];
    dirs.push({key:d.key,label:mt.headsign,from:feed.stops[mt.stops[0]].name,to:feed.stops[mt.stops[mt.n-1]].name,rows:rowsK,cols,shape,
      mainLine:Array.from(mt.stops).map(s=>[feed.stops[s].lon,feed.stops[s].lat]),mapStops,nTrips:d.trips.length});
  }
  dirs.sort((a,b)=>String(a.key).localeCompare(String(b.key)));
  return {dirs};
}

root.Engine={lines,lineDetail,shapePts,loadFeed,buildDay,plan,search,departures,searchStops,distM,walkSec,norm,ACCESS_RADIUS};
})(typeof window!=='undefined'?window:globalThis);
