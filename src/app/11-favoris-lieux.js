// =====================================================================
//  FAVORIS DE LIEUX (Maison, Travail, autres) — arrêts favoris : onglet Arrêts
// =====================================================================
function favs(){ const f=lsGet('mb_favs',{})||{}; return {home:f.home||null,work:f.work||null,list:Array.isArray(f.list)?f.list:[]}; }
const saveFavs=f=>lsSet('mb_favs',f);
let favEdit=false;
const shortLbl=t=>{ t=String(t||'').split(',')[0]; return t.length>22?t.slice(0,21)+'…':t; };
function favItem(r){
  if(r.key&&D){ const g=D.groups.find(x=>x.key===r.key); if(g) return stopItem(g); }
  return {type:'poi',icon:'pin',label:r.label,sub:r.sub||'',lat:+r.lat,lon:+r.lon};
}
function renderFavs(){
  const f=favs(); let h='';
  const chip=(k,icon,name,it)=>it
    ?'<button type="button" class="fv" data-k="'+k+'">'+ic(icon)+'<span>'+esc(name)+'</span>'+(favEdit?'<span class="x" data-del="'+k+'" role="button" aria-label="Supprimer '+esc(name)+'">'+ic('x')+'</span>':'')+'</button>'
    :'<button type="button" class="fv empty" data-k="'+k+'">'+ic('plus')+esc(name)+'</button>';
  h+=chip('home','home','Maison',f.home)+chip('work','brief','Travail',f.work);
  f.list.forEach((it,i)=>{ h+=chip('l'+i,'star',shortLbl(it.label),it); });
  if(f.list.length<6) h+='<button type="button" class="fv add" data-k="add">'+ic('plus')+'Favori</button>';
  if(f.home||f.work||f.list.length) h+='<button type="button" class="fv ed" data-k="edit" aria-label="'+(favEdit?'Terminer la modification des favoris':'Modifier les favoris')+'">'+(favEdit?ic('check')+'Fini':ic('edit'))+'</button>';
  $('#favs').innerHTML=h;
}
function setDest(it,thenGo){
  sel.to=it; $('#to').value=it.label; syncField('to'); setNote('search');
  const fv=$('#from').value.trim();
  if(!fv||fv==='Localisation…'){ sel.from=null; useGps(thenGo?()=>$('#go').click():undefined); }
  else if(thenGo) $('#go').click();
}
$('#favs').addEventListener('click',async e=>{
  const b=e.target.closest('.fv'); if(!b) return; const k=b.dataset.k; const f=favs();
  if(k==='edit'){ favEdit=!favEdit; renderFavs(); return; }
  const del=e.target.closest('[data-del]');
  if(del){ const d=del.dataset.del; if(d==='home') f.home=null; else if(d==='work') f.work=null; else f.list.splice(+d.slice(1),1); saveFavs(f); renderFavs(); toast('Favori supprimé'); return; }
  if(k==='add'||b.classList.contains('empty')){
    const inp=$('#to'); const it=inp.value.trim()?await resolve('to'):null;
    if(!it||it.type==='gps'){ setNote('search','info','Tape d\'abord une adresse ou un arrêt dans <b>« Arrivée »</b>, puis touche <b>'+(k==='home'?'Maison':k==='work'?'Travail':'Favori')+'</b> pour l\'enregistrer.'); inp.focus(); return; }
    const rec={label:it.label,sub:it.sub||'',lat:it.lat,lon:it.lon}; if(it.type==='stop') rec.key=it.key;
    if(k==='home') f.home=rec; else if(k==='work') f.work=rec; else if(!f.list.some(x=>x.label===rec.label)) f.list.push(rec);
    saveFavs(f); renderFavs(); setNote('search'); toast((k==='home'?'Maison':k==='work'?'Travail':'Favori')+' enregistré'); return;
  }
  const it=k==='home'?f.home:k==='work'?f.work:f.list[+k.slice(1)]; if(it) setDest(favItem(it));
});
