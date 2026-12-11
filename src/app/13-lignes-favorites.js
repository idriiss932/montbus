// =====================================================================
//  LIGNES FAVORITES : étoile dans « Lignes », rangée « Mes lignes » sur l'accueil
// =====================================================================
function favLines(){ const a=lsGet('mb_favlines',[]); return Array.isArray(a)?a.filter(f=>f&&f.short):[]; }
const sameLine=(f,l)=>f.id===l.id||f.short===l.short;
const isFavLine=l=>favLines().some(f=>sameLine(f,l));
function toggleFavLine(l){
  let a=favLines(); const on=!a.some(f=>sameLine(f,l));
  a=on?a.concat([{id:l.id,short:l.short}]):a.filter(f=>!sameLine(f,l));
  lsSet('mb_favlines',a); renderMyLines(); syncLfav();
  toast(on?'Ligne '+esc(l.short)+' ajoutée à l\'accueil':'Ligne '+esc(l.short)+' retirée des favoris'); return on;
}
function syncLfav(){
  const b=$('#lfav'); if(!b||!LS.line) return; const on=isFavLine(LS.line);
  b.setAttribute('aria-pressed',on); b.setAttribute('aria-label',on?'Retirer des lignes favorites':'Ajouter aux lignes favorites');
}
$('#lfav').onclick=function(){
  if(!LS.line) return; const on=toggleFavLine(LS.line); this.classList.remove('pop'); void this.offsetWidth; this.classList.add('pop');
  const k=[...document.querySelectorAll('#linelist [data-star]')].find(x=>x.dataset.star===LS.line.id); if(k) k.setAttribute('aria-pressed',on);
};
let mlSeq=0;
async function renderMyLines(){
  const box=$('#mylines'), row=$('#mlrow'); if(!box) return;
  if(!D){ box.hidden=true; return; }
  const favs=favLines().map(f=>D.lines.find(l=>l.id===f.id)||D.lines.find(l=>l.short===f.short)).filter(Boolean);
  box.hidden=false;
  if(!favs.length){ row.innerHTML='<button class="ml add" type="button" data-add="1">'+ic('star')+'Ajoute tes lignes préférées</button>'; return; }
  const seq=++mlSeq, info=new Map(); let located=false;
  const paint=()=>{ if(seq!==mlSeq) return; const ns=nowSecOf();
    row.innerHTML=favs.map((l,i)=>{ const n=info.get(l.short); let mid,end='';
      if(n){ const m=Math.round((n.x.dep-ns)/60); mid='<b>'+esc(n.x.headsign||l.long)+'</b><small>'+esc(n.g.name)+' · '+Math.round(n.d/10)*10+' m</small>'; end='<span class="wh">'+fmt(n.x.dep)+'<small>'+(m<=0?'maintenant':'dans '+hmStr(m))+'</small></span>'; }
      else if(located) mid='<b>Ligne '+esc(l.short)+'</b><small>Pas de passage près de toi</small>';
      else mid='<b>'+esc(l.long)+'</b><small>Voir les horaires</small>';
      return '<button class="ml" type="button" data-r="'+esc(l.id)+'" style="--i:'+i+';--c:'+routeColor(l)+'">'+badge(l)+'<span class="mt">'+mid+'</span>'+end+'</button>'; }).join(''); };
  paint();
  if(!NEAR.pos) return;
  const now=new Date(), ymd=ymdOfDate(now), ns=nowSecOf();
  if(ymd<D.validFrom||ymd>D.validTo) return;
  const {lat,lon}=NEAR.pos, want=new Set(favs.map(l=>l.short));
  const gs=D.groups.map(g=>({g,d:E.distM(lat,lon,g.lat,g.lon)})).filter(x=>x.d<=1500).sort((a,b)=>a.d-b.d).slice(0,8);
  const lists=await Promise.all(gs.map(async x=>{ try{ return (await Eng.call('departures',ymd,x.g.ids,ns,60)).map(z=>({g:x.g,d:x.d,x:z})); }catch(e){ return []; } }));
  if(seq!==mlSeq) return; located=true;
  for(const it of lists.flat()){ if(!want.has(it.x.route.short)) continue; const c=info.get(it.x.route.short); if(!c||it.x.dep<c.x.dep) info.set(it.x.route.short,it); }
  paint();
}
$('#mlrow').addEventListener('click',e=>{ const b=e.target.closest('.ml'); if(!b) return; if(b.dataset.add) navTo('lines'); else navTo('lines',b.dataset.r); });
