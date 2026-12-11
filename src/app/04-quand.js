// =====================================================================
//  QUAND : jour + heure (fenêtre en bas d'écran)
// =====================================================================
function whenHTML(){
  const d=when.dt, diff=Math.round((sod(d)-sod(new Date()))/86400000);
  const day=diff===0?"Aujourd'hui":diff===1?'Demain':FR_D[d.getDay()]+' '+d.getDate()+' '+FR_M[d.getMonth()];
  return esc(day)+' <span>·</span> '+pad(d.getHours())+':'+pad(d.getMinutes());
}
function syncWhen(animate){
  const el=$('#whenlabel'), h=whenHTML();
  if(el.innerHTML!==h){ el.innerHTML=h; if(animate&&!REDUCED){ el.classList.remove('flip'); void el.offsetWidth; el.classList.add('flip'); } }
  checkRange();
}
function setWhen(dt,user){ when.dt=dt; if(user){ when.auto=false; } when.touched=Date.now(); syncWhen(true); }
$('#mode').addEventListener('click',e=>{
  const b=e.target.closest('[data-m]'); if(!b) return; when.mode=b.dataset.m; $('#mode').dataset.v=when.mode;
  $$('#mode [data-m]').forEach(x=>x.setAttribute('aria-checked',x===b));
});
function checkRange(){
  if(!D){ setNote('range'); return; }
  const y=ymdOfDate(when.dt);
  if(y<D.validFrom||y>D.validTo) setNote('range','warn','Cette date est hors de la période couverte par les horaires du réseau ('+fmtYmd(D.validFrom)+' → '+fmtYmd(D.validTo)+') : aucun bus ne sera trouvé.');
  else setNote('range');
}
function dayChips(box,current,onPick,opts){
  opts=opts||{}; box.innerHTML=''; const today=sod(new Date()), list=[];
  for(let i=0;i<7;i++){ const d=new Date(today); d.setDate(d.getDate()+i); list.push(d); }
  const inList=list.some(d=>sameDay(d,current)); if(!inList) list.push(sod(current));
  list.forEach(d=>{
    const diff=Math.round((d-today)/86400000), b=document.createElement('button');
    b.type='button'; b.className='day'; b.setAttribute('aria-pressed',sameDay(d,current));
    b.innerHTML='<small>'+(diff===0?'Auj.':diff===1?'Dem.':FR_D[d.getDay()])+'</small><b>'+d.getDate()+'</b><small>'+FR_M[d.getMonth()]+'</small>';
    b.onclick=()=>onPick(d); box.appendChild(b);
  });
  const o=document.createElement('label'); o.className='day other';
  o.innerHTML=ic('cal','width:22px;height:22px')+'<small>Autre</small><input type="date" aria-label="Choisir une autre date">';
  const inp=o.querySelector('input'); inp.min=ymdIso(today); if(D&&D.validTo) inp.max=ymdIso(dateOfYmd(D.validTo));
  inp.value=ymdIso(current); inp.onchange=()=>{ if(inp.value){ const [Y,M,Dd]=inp.value.split('-'); onPick(new Date(+Y,+M-1,+Dd)); } };
  box.appendChild(o);
  const on=box.querySelector('[aria-pressed=true]');
  if(on&&box.scrollTo){ const left=on.getBoundingClientRect().left-box.getBoundingClientRect().left+box.scrollLeft; box.scrollTo({left:Math.max(0,left-24),behavior:'auto'}); }
}
const ymdIso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());

// --- fenêtre modale générique ---
let sheet=null;
function openSheet(html,onReady){
  closeSheet(true);
  const trigger=document.activeElement;
  const scrim=document.createElement('div'); scrim.className='scrim';
  const el=document.createElement('div'); el.className='sheet'; el.setAttribute('role','dialog'); el.setAttribute('aria-modal','true'); el.setAttribute('aria-labelledby','sheet-t');
  el.innerHTML='<div class="grab"></div>'+html;
  document.body.append(scrim,el);
  ['main','.tabbar','.appbar','footer'].forEach(s=>{ const n=$(s); if(n) n.inert=true; });
  sheet={el,scrim,trigger};
  requestAnimationFrame(()=>{ scrim.classList.add('open'); el.classList.add('open'); });
  scrim.addEventListener('click',()=>closeSheet());
  el.addEventListener('keydown',e=>{
    if(e.key==='Escape'){ e.stopPropagation(); closeSheet(); }
    else if(e.key==='Tab'){ const f=[...el.querySelectorAll('button,input,[tabindex="0"]')].filter(x=>!x.disabled&&x.tabIndex>=0&&x.offsetParent!==null); if(!f.length) return; const a=f[0], z=f[f.length-1];
      if(e.shiftKey&&document.activeElement===a){ e.preventDefault(); z.focus(); } else if(!e.shiftKey&&document.activeElement===z){ e.preventDefault(); a.focus(); } }
  });
  // glisser vers le bas pour fermer
  let y0=null,dy=0;
  el.querySelector('.grab').addEventListener('pointerdown',e=>{ y0=e.clientY; dy=0; el.style.transition='none'; e.target.setPointerCapture(e.pointerId); });
  el.querySelector('.grab').addEventListener('pointermove',e=>{ if(y0===null) return; dy=Math.max(0,e.clientY-y0); el.style.transform='translateY('+dy+'px)'; });
  const end=()=>{ if(y0===null) return; y0=null; el.style.transition=''; el.style.transform=''; if(dy>90) closeSheet(); };
  el.querySelector('.grab').addEventListener('pointerup',end); el.querySelector('.grab').addEventListener('pointercancel',end);
  if(onReady) onReady(el);
  setTimeout(()=>{ const f=el.querySelector('[data-focus]')||el.querySelector('button'); if(f) f.focus({preventScroll:true}); },60);
  return el;
}
function closeSheet(instant){
  if(!sheet) return; const {el,scrim,trigger}=sheet; sheet=null;
  ['main','.tabbar','.appbar','footer'].forEach(s=>{ const n=$(s); if(n) n.inert=false; });
  const done=()=>{ el.remove(); scrim.remove(); };
  if(instant||REDUCED) done(); else { scrim.classList.remove('open'); el.classList.remove('open'); setTimeout(done,320); }
  if(trigger&&trigger.focus&&document.contains(trigger)) trigger.focus({preventScroll:true});
}
addEventListener('keydown',e=>{ if(e.key==='Escape'&&sheet) closeSheet(); });

function wheel(el,count,get,set){
  const H=44; let lock=0, cur=-1;
  el.innerHTML=Array.from({length:count},(_,i)=>'<button type="button" tabindex="-1" aria-hidden="true" data-i="'+i+'">'+pad(i)+'</button>').join('');
  const mark=i=>{ if(cur>=0&&el.children[cur]) el.children[cur].setAttribute('aria-selected','false'); cur=i; if(el.children[i]) el.children[i].setAttribute('aria-selected','true'); el.setAttribute('aria-valuenow',i); el.setAttribute('aria-valuetext',pad(i)); };
  const go=(i,smooth)=>{ i=Math.max(0,Math.min(count-1,i)); mark(i); lock=Date.now()+(smooth?500:80); el.scrollTo({top:i*H,behavior:smooth&&!REDUCED?'smooth':'auto'}); };
  el.addEventListener('scroll',()=>{ if(Date.now()<lock) return; const i=Math.max(0,Math.min(count-1,Math.round(el.scrollTop/H))); if(i!==cur){ mark(i); set(i); } },{passive:true});
  el.addEventListener('click',e=>{ const b=e.target.closest('[data-i]'); if(!b) return; const i=+b.dataset.i; go(i,true); set(i); });
  el.addEventListener('keydown',e=>{ const k={ArrowUp:-1,ArrowDown:1,PageUp:-5,PageDown:5}[e.key]; if(!k) return; e.preventDefault(); const i=Math.max(0,Math.min(count-1,cur+k)); go(i,true); set(i); });
  go(get(),false);
  return {go};
}
$('#whenbtn').onclick=()=>{
  const d=when.dt;
  openSheet('<div class="sh"><h2 id="sheet-t">Quand ?</h2><button class="btn pri" type="button" data-ok data-focus>Terminé</button></div>'
    +'<div class="days" id="sdays" role="group" aria-label="Jour"></div>'
    +'<div class="wheels"><div class="wheel" id="w-h" role="spinbutton" tabindex="0" aria-label="Heure" aria-valuemin="0" aria-valuemax="23"></div><span class="sep" aria-hidden="true">:</span><div class="wheel" id="w-m" role="spinbutton" tabindex="0" aria-label="Minutes" aria-valuemin="0" aria-valuemax="59"></div></div>'
    +'<div class="quick"><button class="chip now" type="button" data-q="now">Maintenant</button><button class="chip" type="button" data-q="+30">Dans 30 min</button><button class="chip" type="button" data-q="+60">Dans 1 h</button><button class="chip" type="button" data-q="07:30">7 h 30</button><button class="chip" type="button" data-q="12:00">Midi</button><button class="chip" type="button" data-q="18:00">18 h</button></div>',
  el=>{
    let wh,wm;
    const days=()=>dayChips(el.querySelector('#sdays'),when.dt,dd=>{ const t=when.dt; setWhen(new Date(dd.getFullYear(),dd.getMonth(),dd.getDate(),t.getHours(),t.getMinutes()),true); days(); });
    days();
    wh=wheel(el.querySelector('#w-h'),24,()=>when.dt.getHours(),h=>{ const t=when.dt; setWhen(new Date(t.getFullYear(),t.getMonth(),t.getDate(),h,t.getMinutes()),true); });
    wm=wheel(el.querySelector('#w-m'),60,()=>when.dt.getMinutes(),m=>{ const t=when.dt; setWhen(new Date(t.getFullYear(),t.getMonth(),t.getDate(),t.getHours(),m),true); });
    el.querySelector('[data-ok]').onclick=()=>closeSheet();
    el.querySelector('.quick').onclick=e=>{
      const b=e.target.closest('[data-q]'); if(!b) return; const q=b.dataset.q, t=when.dt; let n;
      if(q==='now') n=new Date(); else if(q[0]==='+') n=new Date(Date.now()+(+q)*60000); else { const [h,m]=q.split(':'); n=new Date(t.getFullYear(),t.getMonth(),t.getDate(),+h,+m); }
      setWhen(n,q!=='now'); if(q==='now') when.auto=true; wh.go(n.getHours(),true); wm.go(n.getMinutes(),true); days();
    };
  });
};
