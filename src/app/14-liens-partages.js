// =====================================================================
//  LIENS PARTAGÉS (#t=…) ET RACCOURCIS (#go=home|work)
// =====================================================================
function handleHash(){
  const h=location.hash.slice(1); if(!/^(t|go)=/.test(h)) return false;
  if(!D) return true;                                   // traité dès que les horaires sont prêts
  const prm=new URLSearchParams(h);
  try{ history.replaceState(null,'','#'+HASH.route); }catch(e){}
  showTab('route');
  if(prm.get('t')){
    try{
      const o=b64d(prm.get('t')); const mk=x=>({type:'poi',icon:'pin',label:String(x[0]).slice(0,120),sub:'',lat:+x[1],lon:+x[2]});
      const A=mk(o.a), B=mk(o.b); if(![A.lat,A.lon,B.lat,B.lon].every(Number.isFinite)) return true;
      sel.from=A; sel.to=B; $('#from').value=A.label; $('#to').value=B.label; syncField('from'); syncField('to');
      $('#mode [data-m='+(o.m==='a'?'arrive':'depart')+']').click();
      const d=String(o.d||''), tm=String(o.t||'').split(':');
      if(/^\d{8}$/.test(d)&&tm.length===2) setWhen(new Date(+d.slice(0,4),+d.slice(4,6)-1,+d.slice(6,8),+tm[0],+tm[1]),true);
      toast('Trajet partagé chargé'); setTimeout(()=>$('#go').click(),300);
    }catch(e){ toast('Lien de trajet illisible'); }
  } else if(prm.get('go')){
    const f=favs(), it=prm.get('go')==='home'?f.home:f.work;
    if(!it){ toast('Enregistre d\'abord ton '+(prm.get('go')==='home'?'domicile':'travail')+' (bouton Maison / Travail sous les champs).'); return true; }
    when.dt=new Date(); when.auto=true; when.touched=Date.now(); syncWhen();
    $('#mode [data-m=depart]').click(); setDest(favItem(it),true);
  }
  return true;
}
