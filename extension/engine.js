// The offscreen context owns a single recording and a reusable local worker.
let active, worker, idle;
const current = s => active === s;
function release(s) {
  clearTimeout(s.deadline);
  clearInterval(s.pulse);
  s.stream?.getTracks().forEach(t=>t.stop());
}
function retire(s, reset=false) {
  if (!current(s)) return;
  release(s);
  active=null;
  if(reset) {
    worker?.dispose();
    worker=null;
    s.audio.context?.close().catch(()=>{});
  }
  idle=setTimeout(()=>{ worker?.dispose(); worker=null; },90000);
}
function notify(s,event) {
  if(!current(s)) return;
  chrome.runtime.sendMessage({target:'router',owner:s.owner,event})
    .then(r=>{ if (!r?.alive) retire(s,true); })
    .catch(()=>retire(s,true));
}
function fail(s,error) {
  if(!current(s)) return;
  console.warn('Dictation stopped',error.name);
  const denied=['NotAllowedError','SecurityError'].includes(error.name);
  notify(s,{kind:'error',text:denied?'Allow microphone access in nAvanIt AI Vocal settings.':
    error.name==='NotFoundError'?'No microphone found.':'Dictation stopped. Check your microphone and try again.'});
  retire(s,true);
}
async function start(s) {
  try {
    clearTimeout(idle);
    worker ??= new TinyASRWorkerClient();
    worker.onError=e=>fail(s,e);
    worker.onTranscript=r=>{
      if (r.text.trim() && r.text!==s.text) {
        s.text=r.text;
        s.last=performance.now();
        notify(s,{kind:'preview',text:r.text});
      }
    };
    s.deadline=setTimeout(()=>fail(s,Error('Timeout')),45000);
    s.pulse=setInterval(()=>notify(s,{kind:'ping'}),2000);
    await worker.start();
    if(!current(s)) return;
    const permission = await navigator.permissions.query({name:'microphone'});
    if(permission.state!=='granted') throw new DOMException('Permission required','NotAllowedError');
    if(!current(s)) return;
    const stream=await navigator.mediaDevices.getUserMedia({
      audio:{channelCount:1,noiseSuppression:true,echoCancellation:true},video:false
    });
    if(!current(s)) {stream.getTracks().forEach(t=>t.stop());return;}
    s.stream=stream;
    stream.getAudioTracks()[0].onended=()=>fail(s,Error('Disconnected'));
    s.audio.onError=e=>fail(s,e);
    s.audio.onChunk=pcm=>{
      if(!current(s)) return;
      worker.push(pcm);
      if(s.ending) return;
      let energy=0;
      for(const x of pcm) energy+=x*x;
      const rms=Math.sqrt(energy/pcm.length);
      if(rms>0.02) s.last=performance.now();
      notify(s,{kind:'meter',level:Math.min(1,rms*10)});
      if(s.ready && s.auto && s.text && performance.now()-s.last>2600 && worker.getPendingChunks()<4) finish(s);
    };
    await s.audio.start(stream);
    if(!current(s)) {s.audio.context?.close().catch(()=>{});return;}
    s.ready=true;
    clearTimeout(s.deadline);
    s.deadline=setTimeout(()=>finish(s),300000);
    notify(s,{kind:'listening'});
  } catch(e) {fail(s,e);}
}
async function finish(s) {
  if(!current(s)||s.ending||!s.ready) return;
  s.ending=true;
  clearTimeout(s.deadline);
  notify(s,{kind:'finishing'});
  try {
    await s.audio.stop();
    s.stream.getTracks().forEach(t=>t.stop());
    if(!current(s)) return;
    const result=await worker.stop();
    notify(s,{kind:'final',text:result.text});
    retire(s);
  } catch(e) {fail(s,e);}
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(m.target!=='engine'||sender.tab) return;
  const s=active;
  if(m.kind==='start'){
    if(s) return void reply({error:'Finish the other recording first.'});
    active={owner:m.owner,auto:m.auto,audio:new AudioEngine()};
    start(active);
  } else if(s && (m.kind==='disable'||(m.kind==='gone'&&s.owner.tab===m.tab)||
            (m.kind==='switch'&&s.owner.tab!==m.tab))){
    notify(s,{kind:'cancelled'});
    retire(s,true);
  } else if(s && s.owner.doc===m.owner?.doc && s.owner.id===m.owner.id){
    if(m.kind==='stop') finish(s);
    if(m.kind==='cancel') retire(s,true);
  }
  reply({ok:true});
});
