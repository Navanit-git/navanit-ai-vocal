const btn=document.querySelector('#enable'),auto=document.querySelector('#auto'),statusLine=document.querySelector('#status');
async function render(){
  const prefs=await chrome.storage.local.get({enabled:false,auto:false});
  const granted=(await navigator.permissions.query({name:'microphone'})).state==='granted';
  const on=prefs.enabled&&granted;
  btn.textContent=on?'Disable voice typing':'Allow microphone and enable';
  btn.dataset.on=String(on);
  statusLine.textContent=on?'Enabled · Microphone opens only when you start dictation.':'Voice typing is off.';
  auto.checked=prefs.auto;
}
auto.onchange=()=>chrome.storage.local.set({auto:auto.checked});
btn.onclick=async()=>{
  btn.disabled=true;
  try{
    const enabled=btn.dataset.on!=='true';
    if(enabled){
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      stream.getTracks().forEach(t=>t.stop());
    }
    await chrome.storage.local.set({enabled});
    await render();
  }catch(e){
    statusLine.textContent='Microphone unavailable. Check the browser and system microphone permissions, then retry.';
  }finally{btn.disabled=false;}
};
chrome.commands.getAll().then(list=>document.querySelector('#key').textContent=list.find(c=>c.name==='dictate')?.shortcut||'Unassigned');
render();
