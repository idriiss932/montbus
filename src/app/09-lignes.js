// =====================================================================
//  LIGNES & HORAIRES
// =====================================================================
const LS={route:null,line:null,dir:0,detail:null,date:sod(new Date()),map:null};
function renderLineList(){
  const box=$('#linelist'); if(!box) return;
  if(!D){ box.innerHTML='<div class="notice info">'+ic('info')+'<div class="body">Les horaires ne sont pas encore chargés…</div></div>'; return; }
  const q=E.norm($('#lfilter').value); $('#lsearch').classList.toggle('has',!!$('#lfilter').value);
  let rest=D.lines.filter(l=>!q||E.norm(l.short+' '+l.long).includes(q));
  const groups=[['Lignes urbaines',l=>/^[A-Z]$/.test(l.short)],['Lignes périurbaines',l=>/^\d+$/.test(l.short)],['Scolaire & navettes',()=>true]];
  let html='',i=0;
  for(const [name,fn] of groups){
    const g=rest.filter(fn); rest=rest.filter(l=>!g.includes(l)); if(!g.length) continue;
    html+='<h3 class="cap">'+name+'</h3><div class="lgrid">'+g.map(l=>{ const on=isFavLine(l); return '<div class="lw"><button class="lcard" type="button" data-r="'+esc(l.id)+'" style="--i:'+Math.min(i++,24)+';--c:'+routeColor(l)+'">'+badge(l)+'<span>'+esc(l.long)+'</span></button><button class="favbtn" type="button" data-star="'+esc(l.id)+'" aria-pressed="'+on+'" aria-label="'+(on?'Retirer la ligne '+esc(l.short)+' des favoris':'Ajouter la ligne '+esc(l.short)+' aux favoris')+'">'+ic('star')+'</button></div>'; }).join('')+'</div>';
  }
  box.innerHTML=html||'<div class="notice warn">'+ic('alert')+'<div class="body">Aucune ligne ne correspond.</div></div>';
}
$('#lfilter').addEventListener('input',renderLineList);
$('#lsearch .clr').onclick=()=>{ $('#lfilter').value=''; renderLineList(); $('#lfilter').focus(); };
$('#linelist').addEventListener('click',e=>{
  const s=e.target.closest('[data-star]'); if(s){ const l=D.lines.find(x=>x.id===s.dataset.star); if(l){ const on=toggleFavLine(l); s.setAttribute('aria-pressed',on); s.setAttribute('aria-label',(on?'Retirer la ligne ':'Ajouter la ligne ')+l.short+(on?' des favoris':' aux favoris')); s.classList.remove('pop'); void s.offsetWidth; s.classList.add('pop'); } return; }
  const c=e.target.closest('.lcard'); if(c) navTo('lines',c.dataset.r); });
async function openLine(id){
  const line=D.lines.find(l=>l.id===id); if(!line){ navTo('lines',null,true); return; }
  LS.route=id; LS.line=line; LS.dir=0; LS.date=sod(when.dt); LS.focus=null; wantDate();
  $('#lines-home').hidden=true; $('#line-detail').hidden=false; $('#lmap').hidden=true; $('#lmapbtn').lastChild.textContent='Voir le tracé sur la carte';
  $('#ltitle').innerHTML=badge(LS.line)+'<span class="n">'+esc(LS.line.long)+'</span>'; syncLfav();
  $('#tt').innerHTML='<div class="sk" style="height:200px;border:0"></div>'; $('#ldir').innerHTML='';
  window.scrollTo({top:0,behavior:'auto'});
  renderLineDays(); await loadLineDetail();
}
function renderLineDays(){ dayChips($('#ldays'),LS.date,d=>{ LS.date=d; renderLineDays(); loadLineDetail(); }); }
async function loadLineDetail(){
  const id=LS.route, y=ymdOfDate(LS.date);
  try{ const det=await Eng.call('lineDetail',id,y); if(LS.route!==id||y!==ymdOfDate(LS.date)) return; LS.detail=det; }
  catch(err){ $('#tt').innerHTML='<div class="notice err" style="margin:12px">'+esc(err.message)+'</div>'; return; }
  if(LS.dir>=LS.detail.dirs.length) LS.dir=0;
  renderDirs(); renderTT(); if(!$('#lmap').hidden) renderLineMap();
  applyWant();
}
function closeLine(){
  for(const m of [...maps]) if(m.line){ try{ m.map.remove(); }catch(e){} maps.delete(m); }
  LS.map=null; $('#lmap').innerHTML=''; $('#lmap').hidden=true; LS.route=null; $('#line-detail').hidden=true; $('#lines-home').hidden=false;
}
$('#lback').onclick=()=>navBack('lines');
function renderDirs(){
  const Dd=LS.detail; $('#ldir').innerHTML=Dd.dirs.map((d,i)=>'<button type="button" data-d="'+i+'" aria-pressed="'+(i===LS.dir)+'"><small>Direction</small><b>'+esc(d.label||d.to)+'</b></button>').join('');
}
$('#ldir').addEventListener('click',e=>{ const b=e.target.closest('[data-d]'); if(!b) return; LS.dir=+b.dataset.d; renderDirs(); renderTT(); if(!$('#lmap').hidden) renderLineMap(); });
function renderTT(){
  const dir=LS.detail&&LS.detail.dirs[LS.dir], box=$('#tt'); if(!dir) return;
  const today=ymdOfDate(new Date()), nowSec=nowSecOf(), y=ymdOfDate(LS.date);
  const diff=Math.round((sod(LS.date)-sod(new Date()))/86400000);
  $('#ttinfo').textContent=(diff===0?"Aujourd'hui":diff===1?'Demain':FR_D[LS.date.getDay()]+' '+LS.date.getDate()+' '+FR_M[LS.date.getMonth()])+' · '+dir.cols.length+' départ'+(dir.cols.length>1?'s':'');
  if(!dir.cols.length){ box.innerHTML='<div class="notice warn" style="margin:12px">'+ic('alert')+'<div class="body">Pas de service sur ce sens ce jour-là. Essaie un autre jour.</div></div>'; return; }
  const nx=y===today?dir.cols.findIndex(c=>{ const f=c.t.find(x=>x!==null); return f>=nowSec; }):-1;
  let h='<table><tbody>';
  dir.rows.forEach((s,ri)=>{
    const here=LS.focus&&LS.focus.ri===ri;
    h+='<tr'+(here?' class="here"':ri===0||ri===dir.rows.length-1?' class="end"':'')+'><th scope="row">'+esc(D.stops[s].name)+'</th>';
    dir.cols.forEach((c,ci)=>{ const cl=(ci===nx?'nx ':'')+(here&&LS.focus.ci===ci?'me':''); h+='<td'+(cl.trim()?' class="'+cl.trim()+'"':'')+'>'+(c.t[ri]===null?'<i>·</i>':fmt(c.t[ri]))+'</td>'; });
    h+='</tr>';
  });
  box.innerHTML=h+'</tbody></table>';
  const tdf=LS.focus&&LS.focus.ci>=0?box.querySelector('td.me'):null;
  if(tdf){ const thw=(box.querySelector('th')||{}).offsetWidth||0; box.scrollLeft=Math.max(0,tdf.offsetLeft-thw-(box.clientWidth-thw)/2+tdf.offsetWidth/2); }
  else if(nx>0){ const td=box.querySelector('td.nx'); if(td) box.scrollLeft=Math.max(0,td.offsetLeft-box.clientWidth/2+td.offsetWidth/2); } else box.scrollLeft=0;
}
$('#lmapbtn').onclick=function(){
  const box=$('#lmap'); box.hidden=!box.hidden; this.lastChild.textContent=box.hidden?'Voir le tracé sur la carte':'Masquer la carte';
  if(!box.hidden){ box.innerHTML='<div class="ml">Chargement de la carte…</div>'; renderLineMap(); }
};
async function renderLineMap(){
  const dir=LS.detail&&LS.detail.dirs[LS.dir], box=$('#lmap'); if(!dir) return;
  const coords=(dir.shape&&dir.shape.length>1)?dir.shape:dir.mainLine;
  const stopsFc={type:'FeatureCollection',features:dir.mapStops.map(i=>({type:'Feature',geometry:{type:'Point',coordinates:[D.stops[i].lon,D.stops[i].lat]},properties:{n:D.stops[i].name}}))};
  const all=coords.concat(stopsFc.features.map(f=>f.geometry.coordinates));
  const w=Math.min(...all.map(p=>p[0])),e=Math.max(...all.map(p=>p[0])),s=Math.min(...all.map(p=>p[1])),n=Math.max(...all.map(p=>p[1]));
  const data={lineFc:{type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{}},stopsFc,bounds:[[w,s],[e,n]]};
  const cur=LS.map;
  if(cur&&cur.ready){ cur.map.getSource('lroute').setData(data.lineFc); cur.map.getSource('lstops').setData(stopsFc); cur.map.fitBounds(data.bounds,{padding:46,maxZoom:16,duration:500}); return; }
  if(cur){ cur.pending=data; return; }                 // carte en cours de création : elle utilisera ces données
  const st={pending:data,ready:false,map:null}, route=LS.route; LS.map=st;
  let rec=null; try{ rec=await makeMap(box,data.bounds,46); }catch(err){ rec=null; }
  if(!rec){ if(LS.map===st) LS.map=null; box.innerHTML='<div class="ml">La carte nécessite une connexion internet.</div>'; return; }
  if(LS.route!==route||LS.map!==st){ try{ rec.map.remove(); }catch(x){} maps.delete(rec); return; }
  rec.line=true; rec.reopen=()=>{ if(LS.map===st) LS.map=null; if(!box.hidden&&LS.route) renderLineMap(); };
  st.map=rec.map; const map=rec.map, color=routeColor(LS.line);
  map.on('load',()=>{
    const c=st.pending;
    map.addSource('lroute',{type:'geojson',data:c.lineFc}); map.addSource('lstops',{type:'geojson',data:c.stopsFc});
    map.addLayer({id:'lcase',type:'line',source:'lroute',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':mcol(isDark()?'#14121c':'#ffffff'),'line-width':11}});
    map.addLayer({id:'lline',type:'line',source:'lroute',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':mcol(color),'line-width':6}});
    map.addLayer({id:'lstops',type:'circle',source:'lstops',paint:{'circle-radius':['interpolate',['linear'],['zoom'],11,2.5,15,6],'circle-color':mcol('#ffffff'),'circle-stroke-color':mcol(color),'circle-stroke-width':2.5}});
    map.on('click','lstops',ev=>{ const f=ev.features&&ev.features[0]; if(!f) return; new maplibregl.Popup({closeButton:false,className:'mpop',offset:10}).setLngLat(f.geometry.coordinates).setHTML('<b>'+esc(f.properties.n)+'</b>').addTo(map); });
    map.on('mouseenter','lstops',()=>{ map.getCanvas().style.cursor='pointer'; }); map.on('mouseleave','lstops',()=>{ map.getCanvas().style.cursor=''; });
    st.ready=true; map.resize(); map.fitBounds(c.bounds,{padding:46,maxZoom:16,duration:0});
    if(st.pending!==c){ renderLineMap(); }
  });
}
