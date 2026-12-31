chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd === 'dictate' && tab?.id) {
    try { await chrome.tabs.sendMessage(tab.id, {kind:'toggle'}, {frameId:0}); }
    catch { /* Restricted page */ }
  }
});

let creating;
async function getEngine() {
  if (creating) return creating;
  creating = (async () => {
    const contexts = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']});
    if (!contexts.length) await chrome.offscreen.createDocument({
      url:'engine.html', reasons:['USER_MEDIA','WORKERS'],
      justification:'Record the microphone and run on-device speech recognition in a worker.'
    });
  })();
  try { await creating; } finally { creating = null; }
}
const engine = data => chrome.runtime.sendMessage({...data, target:'engine'});
chrome.action.onClicked.addListener(()=>chrome.runtime.openOptionsPage().catch(console.warn));
async function route(m,sender) {
  // The document ID binds results to the initiating document, even after navigation.
  if (sender.url === chrome.runtime.getURL('engine.html')) {
    const {tab,doc,id} = m.owner;
    try {return await chrome.tabs.sendMessage(tab,{...m.event,id},{documentId:doc});}
    catch {return {alive:false};}
  }
  if (!sender.tab || !sender.documentId ||
      !/^https?:/.test(sender.url) ||
      !['start','stop','cancel'].includes(m.kind)) return;
  const owner = {tab:sender.tab.id,doc:sender.documentId,id:m.id};
  if (m.kind === 'start') {
    const prefs = await chrome.storage.local.get({enabled:true,auto:false});
    if (!prefs.enabled) return {error:'Open nAvanIt AI Vocal settings to enable dictation.'};
    if (!sender.tab.active) return {error:'Return to the active tab.'};
    await getEngine();
    const result = await engine({kind:'start',owner,auto:prefs.auto});
    if (result?.needsPermission) {
      await chrome.windows.create({
        url: chrome.runtime.getURL('permission.html'),
        type: 'popup', width: 520, height: 520, focused: true
      });
      return {error:'Allow the microphone in the setup window, then try again.'};
    }
    return result;
  }

  if (!sender.tab.active) return {error:'Return to the active tab.'};
  return engine({kind:m.kind,owner});
}
chrome.runtime.onMessage.addListener((m,sender,reply) => {
  if (m.target !== 'router') return;
  route(m,sender).then(reply,err=>reply({error:err.message}));
  return true;
});
chrome.tabs.onRemoved.addListener(tab => {
  engine({kind:'gone',tab}).catch(()=>{});
});
chrome.tabs.onActivated.addListener(({tabId}) => {
  engine({kind:'switch',tab:tabId}).catch(()=>{});
});
chrome.storage.onChanged.addListener(({enabled},area)=>{
  if (area==='local' && enabled?.newValue===false) engine({kind:'disable'}).catch(()=>{});
});
