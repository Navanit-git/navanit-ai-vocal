// Reset removed options to their default behavior when settings opens.
chrome.storage.local.set({enabled:true,auto:false});
const mic=document.querySelector('#mic'),micStatus=document.querySelector('#micStatus');
async function renderMic(){
  const permission=await navigator.permissions.query({name:'microphone'});
  permission.onchange=renderMic;
  mic.hidden=permission.state==='granted';
  micStatus.textContent=permission.state==='granted'?'Microphone allowed.':
    permission.state==='denied'?'Microphone blocked. Allow it from the icon in the address bar, then reload this page.':
    'Microphone permission is needed before you can dictate.';
}
mic.onclick=async()=>{
  try {
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    stream.getTracks().forEach(t=>t.stop());
    await renderMic();
  } catch(e) {
    micStatus.textContent=e.name==='NotFoundError'?'No microphone found.':
      'Microphone not allowed. Check browser and system settings, then try again.';
  }
};
renderMic();
chrome.commands.getAll().then(list=>document.querySelector('#key').textContent=list.find(c=>c.name==='dictate')?.shortcut||'Unassigned');
