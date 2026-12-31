const settings = () => chrome.runtime.openOptionsPage();
chrome.action.onClicked.addListener(settings);
chrome.runtime.onInstalled.addListener(({reason}) => {
  if (reason === 'install') settings();
});
chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd === 'dictate' && tab?.id) {
    try { await chrome.tabs.sendMessage(tab.id, {kind:'toggle'}, {frameId:0}); }
    catch { await settings(); }
  }
});

let creating;
async function getEngine() {
  if (creating) return creating;
  creating = (async () => {
    const contexts = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']});
    if (!contexts.length) await chrome.offscreen.createDocument({
      url:'engine.html', reasons:['USER_MEDIA','WORKERS'],
      justification:'Capture explicitly requested microphone audio for on-device English speech recognition in a worker.'
    });
  })();
  try { await creating; } finally { creating = null; }
}
const engine = data => chrome.runtime.sendMessage({...data, target:'engine'});
async function route(m,sender) {
  // The document ID binds results to the initiating document, even after navigation.
  if (sender.url === chrome.runtime.getURL('engine.html')) {
    const {tab,doc,id} = m.owner;
    try {
      return await chrome.tabs.sendMessage(tab,{...m.event,id},{documentId:doc});
    } catch { return {alive:false}; }
  }
  if (!sender.tab || sender.frameId !== 0 || !sender.documentId ||
      !/^https?:/.test(sender.url) || !['start','stop','cancel'].includes(m.kind)) return;
  const owner = {tab:sender.tab.id,doc:sender.documentId,id:m.id};
  if (m.kind === 'start') {
    const prefs = await chrome.storage.local.get({enabled:false,auto:false});
    if (!prefs.enabled) return {error:'Open nAvanIt AI Vocal settings to enable dictation.'};
    if (!sender.tab.active) return {error:'Return to the active tab.'};
    await getEngine();
    return engine({kind:'start',owner,auto:prefs.auto});
  }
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
