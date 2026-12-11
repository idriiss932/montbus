// ---------- état ----------
let D=null;                       // résumé du réseau chargé (arrêts, groupes, lignes, validité)
const sel={from:null,to:null};
const when={dt:new Date(),mode:'depart',auto:true,touched:Date.now()};
let ENGINE_READY=false, REG=null;

// ---------- calcul : Web Worker (repli : fil principal) ----------
const Eng=(function(){
  let worker=null, local=null, seq=0; const pending=new Map();
  function useLocal(){
    if(!local) local=E.makeService();
    worker=null;
    for(const [id,p] of [...pending]){ pending.delete(id); run(p.op,p.args).then(p.res,p.rej); }
  }
  function startWorker(){
    if(typeof Worker==='undefined'||typeof Blob==='undefined'||typeof URL==='undefined'||!URL.createObjectURL) return useLocal();
    try{
      const code=document.getElementById('engine').textContent+
        '\n;const __s=Engine.makeService();self.onmessage=async e=>{const m=e.data;try{const r=await __s.call(m.op,m.args);self.postMessage({id:m.id,ok:true,r});}catch(x){self.postMessage({id:m.id,ok:false,e:String(x&&x.message||x)});}};';
      worker=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})));
      worker.onmessage=e=>{ const m=e.data, p=pending.get(m.id); if(!p) return; pending.delete(m.id); m.ok?p.res(m.r):p.rej(new Error(m.e)); };
      worker.onerror=ev=>{ if(ev&&ev.preventDefault) ev.preventDefault(); try{ worker.terminate(); }catch(x){} useLocal(); };
    }catch(e){ useLocal(); }
  }
  function run(op,args){ return new Promise((res,rej)=>{ try{ Promise.resolve(local.call(op,args)).then(res,rej); }catch(e){ rej(e); } }); }
  startWorker();
  return { call(op,...args){
    if(!worker) return run(op,args);
    return new Promise((res,rej)=>{ const id=++seq; pending.set(id,{res,rej,op,args}); worker.postMessage({id,op,args}); });
  }, get isWorker(){ return !!worker; } };
})();
