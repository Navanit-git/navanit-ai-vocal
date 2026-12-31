// The offscreen context owns a single recording and a reusable local worker.
let active, worker, idle;
const current = s => active === s;
function release(s) {
  clearTimeout(s.deadline);
  clearInterval(s.pulse);
  closeMic(s);
}
async function closeMic(s) {
  s.stream?.getTracks().forEach(t=>t.stop());
  s.stream=null;
  try { if(s.audio?.context) await s.audio.stop(); }
  catch(e) { console.warn('Could not close microphone audio graph',e.name); }
}
function retire(s, reset=false) {
  if (!current(s)) return;
  release(s);
  active=null;
  if(reset) {
    worker?.dispose();
    worker=null;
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
  console.warn('Dictation stopped',error.name,error.message);
  const denied=['NotAllowedError','SecurityError'].includes(error.name);
  notify(s,{kind:'error',text:denied?'Allow the microphone in the extension settings, then try again.':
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
    const stream=await navigator.mediaDevices.getUserMedia({
      audio:{channelCount:1,noiseSuppression:true,echoCancellation:true},video:false
    });
    if(!current(s)) return void stream.getTracks().forEach(t=>t.stop());
    s.stream=stream;
    stream.getAudioTracks()[0].onended=()=>fail(s,Error('Microphone disconnected'));
    s.audio=new AudioEngine();
    s.audio.onChunk=pcm=>processAudio(s,pcm);
    s.audio.onError=e=>fail(s,e);
    await s.audio.start(stream);
    if(!current(s)) return void closeMic(s);
    s.ready=true;
    clearTimeout(s.deadline);
    s.deadline=setTimeout(()=>{
      if(current(s)&&!s.autoStopRequested){
        s.autoStopRequested=true;
        notify(s,{kind:'auto-stop'});
      }
    },300000);
    notify(s,{kind:'listening'});
  } catch(e) {fail(s,e);}
}
function processAudio(s,pcm) {
  if(!current(s)||!s.ready||s.ending||!pcm.length) return;
  // push() transfers (empties) the buffer, so measure the level first.
  let energy=0;
  for(const x of pcm) energy+=x*x;
  const rms=Math.sqrt(energy/pcm.length);
  worker.push(pcm);
  if(!current(s)) return;
  if(rms>0.02) s.last=performance.now();
  notify(s,{kind:'meter',level:Math.min(1,rms*10)});
  if(s.auto&&s.text&&performance.now()-s.last>2600&&worker.getPendingChunks()<4&&!s.autoStopRequested){
    s.autoStopRequested=true;
    notify(s,{kind:'auto-stop'});
  }
}
async function finish(s) {
  if(!current(s)||s.stopping||!s.ready) return;
  s.stopping=true;
  clearTimeout(s.deadline);
  notify(s,{kind:'finishing'});
  try {
    await closeMic(s);
    if(!current(s)) return;
    s.ending=true;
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
    const next=active={owner:m.owner,auto:m.auto};
    // This document cannot show a permission prompt; the settings page must.
    navigator.permissions.query({name:'microphone'}).then(({state})=>{
      if(!current(next)) return reply({error:'Recording cancelled.'});
      if(state!=='granted') { active=null; return reply({needsPermission:true}); }
      reply({ok:true});
      start(next);
    }).catch(e=>{ fail(next,e); reply({error:'Could not check microphone permission.'}); });
    return true;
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
