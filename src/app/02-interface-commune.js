// ---------- toasts ----------
function toast(html,opts){
  opts=opts||{}; const box=$('#toasts'), t=document.createElement('div'); t.className='toast';
  t.innerHTML='<span>'+html+'</span>'+(opts.action?'<button type="button" data-a="go">'+esc(opts.action)+'</button>':'')+(opts.sticky?'<button type="button" class="x" data-a="x" aria-label="Fermer">'+ic('x','width:16px;height:16px')+'</button>':'');
  const close=()=>{ if(!t.parentNode) return; t.classList.add('out'); setTimeout(()=>t.remove(),260); };
  t.addEventListener('click',e=>{ const a=e.target.closest('[data-a]'); if(!a) return; if(a.dataset.a==='go'&&opts.onAction) opts.onAction(close); else close(); });
  box.appendChild(t); if(!opts.sticky) setTimeout(close,opts.ms||3800);
  return close;
}

// ---------- bandeaux d'information ----------
const notes=new Map();
function setNote(key,kind,html,icon){
  if(!html) notes.delete(key); else notes.set(key,{kind,html,icon:icon||(kind==='err'||kind==='warn'?'alert':'info')});
  $('#banner').innerHTML=[...notes.entries()].map(([k,n])=>'<div class="notice '+n.kind+'" data-n="'+k+'">'+ic(n.icon)+'<div class="body">'+n.html+'</div></div>').join('');
}

// ---------- thème (modes : auto, clair, sombre, nuit auto) et couleur ----------
const TH=window.MBT||{ACC:{},apply:()=>{},mode:'auto',acc:'rose'};
function setStore(k,v){ try{ localStorage.setItem(k,v); }catch(e){} }
function syncThemeUi(){
  $('#theme-ic').innerHTML='<use href="#i-'+(isDark()?'sun':'moon')+'"/>';
  $$('#themeseg button').forEach(b=>b.setAttribute('aria-checked',b.dataset.th===TH.mode));
  $$('#accseg button').forEach(b=>b.setAttribute('aria-checked',b.dataset.acc===TH.acc));
}
function applyTheme(){ TH.apply(TH.mode,TH.acc); syncThemeUi(); resetMaps(); }
$('#theme').onclick=()=>{ TH.mode=isDark()?'light':'dark'; setStore('mb_theme',TH.mode); applyTheme(); };
$('#themeseg').addEventListener('click',e=>{ const b=e.target.closest('[data-th]'); if(!b) return; TH.mode=b.dataset.th; setStore('mb_theme',TH.mode); applyTheme(); });
$('#accseg').addEventListener('click',e=>{ const b=e.target.closest('[data-acc]'); if(!b) return; TH.acc=b.dataset.acc; setStore('mb_accent',TH.acc); applyTheme(); });
try{ matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{ if(TH.mode==='auto') applyTheme(); }); }catch(e){}
setInterval(()=>{ if(TH.mode==='night'){ const was=isDark(); TH.apply(TH.mode,TH.acc); if(was!==isDark()){ syncThemeUi(); resetMaps(); } } },300000);
syncThemeUi();

// ---------- en-tête qui prend une ombre au défilement ----------
let ticking=false;
addEventListener('scroll',()=>{ if(ticking) return; ticking=true; requestAnimationFrame(()=>{ $('#appbar').classList.toggle('stuck',scrollY>4); ticking=false; }); },{passive:true});
