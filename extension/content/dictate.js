(() => {
  'use strict';
  const host=document.createElement('div');
  host.style.cssText='all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important;display:block!important';
  const root=host.attachShadow({mode:'closed'});
  root.innerHTML=`
    <style>
      *{box-sizing:border-box}
      button{font:600 13px system-ui;cursor:pointer;pointer-events:auto;border:0;border-radius:50px;display:grid;place-items:center;padding:0;color:white}
      button:focus-visible{outline:3px solid #e7b538;outline-offset:2px}
      button:disabled{opacity:.45;cursor:wait}
      [hidden]{display:none!important}
      #mic{position:fixed;width:30px;height:30px;background:#12695c;box-shadow:0 1px 5px #00251f40,0 0 0 2px #fff}
      #mic:hover{background:#07443b}
      section{position:fixed;width:min(322px,96vw);background:#102e2c;color:white;border:1px solid #ffffff27;padding:12px;border-radius:18px;box-shadow:0 9px 32px #00161240;pointer-events:auto;font:14px/1.45 system-ui;direction:ltr;text-align:left}
      #row{display:flex;gap:9px;align-items:center}
      #status{flex:1;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
      #stop{background:#adf2d3;color:#083b31;height:34px;padding:0 13px}
      #bars{display:flex;align-items:center;gap:3px;height:25px}
      i{border-radius:5px;background:#78e9ba;width:3px;height:4px;transition:height .09s}
      #preview{color:#ecfcf6;white-space:pre-wrap;overflow-wrap:anywhere;max-height:105px;overflow:auto;margin-top:9px;user-select:text}
      #preview:empty{display:none}
    </style>
    <button id="mic" title="Dictate in English" aria-label="Start nAvanIt AI Vocal dictation" hidden>
      <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>
    </button>
    <section hidden>
      <div id="row"><div id="bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
      <span id="status" role="status"></span>
      <button id="stop">Stop</button></div>
      <div id="preview"></div>
    </section>`;
  const $=q=>root.querySelector(q);
  const mic=$('#mic'), bar=$('section'), status=$('#status'), preview=$('#preview'),
    stop=$('#stop'), bars=[...root.querySelectorAll('i')];
  let field, session, enabled=false, timer, hide, frame, fallback='', savedSelection=null, permissionResume=null;
  const standard=el=>el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
  function eligible(el){
    if(!el || !el.isConnected) return false;
    // closest() stops at a shadow root, so check each shadow host too.
    for(let node=el;node;node=node.getRootNode().host){
      if(node.closest('[inert],[aria-disabled=true],[aria-readonly=true],[aria-hidden=true]')) return false;
    }
    if(standard(el)){
      if(el.inputMode==='numeric'||el.inputMode==='decimal') return false;
      if(el.readOnly||el.matches(':disabled')||!['text','search','textarea'].includes(el.type)) return false;
    } else if(!el.isContentEditable) return false;
    const hints=['autocomplete','name','id','aria-label','placeholder'].map(a=>el.getAttribute(a)||'').join(' ');
    if(/password|passcode|one-time-code|\botp\b|\bcvv\b|\bcvc\b|cc-|credit.?card|card.?number|security.?code|secret|api.?key|\bpin\b/i.test(hints)) return false;
    return getComputedStyle(el).webkitTextSecurity==='none' || !getComputedStyle(el).webkitTextSecurity;
  }
  function activeElement(){
    let el=document.activeElement;
    while(el?.shadowRoot?.activeElement) el=el.shadowRoot.activeElement;
    return el;
  }
  const inFrame=window!==window.top;
  function focused(){
    // An inactive TinyMCE frame still reports its editable body as activeElement.
    if(inFrame && !document.hasFocus()) return null;
    const el=activeElement();
    return eligible(el)?el:null;
  }
  function place(){
    frame=0;
    if(!field || !host.isConnected) return;
    const r=field.getBoundingClientRect();
    const visible=r.width>20 && r.height>10 && r.top<innerHeight && r.bottom>0 && r.right>0 && r.left<innerWidth;
    if(!session && bar.hidden) mic.hidden=!visible;
    const clamp=(x,max)=>Math.max(4,Math.min(max-4,x));
    mic.style.left=clamp(r.width<115?r.right+5:r.right-37,innerWidth-30)+'px';
    mic.style.top=clamp(r.bottom-Math.min(39,(r.height+30)/2),innerHeight-30)+'px';
    if(!bar.hidden){
      bar.style.left=clamp((r.left+r.right-bar.offsetWidth)/2,innerWidth-bar.offsetWidth)+'px';
      bar.style.top=clamp(r.bottom+9+bar.offsetHeight<innerHeight?r.bottom+9:r.top-bar.offsetHeight-9,innerHeight-bar.offsetHeight)+'px';
    }
  }
  const layout=()=>{if(field&&!frame)frame=requestAnimationFrame(place);};
  const observer=new ResizeObserver(layout);

  function refresh(){
    if(session||!bar.hidden) return;
    const next=enabled?focused():null;
    if(next!==field) savedSelection=null;
    field=next;
    observer.disconnect();
    if(!field || !document.documentElement){host.remove();return;}
    // Modal dialogs sit in the browser's top layer, above elements on the page.
    // Mount inside the active dialog so the controls stay visible and interactive.
    let node=field, dialog=null;
    while(node){
      dialog=node.closest?.('dialog:modal');
      if(dialog) break;
      node=node.getRootNode?.().host;
    }
    const container=dialog || document.documentElement;
    if(host.parentNode!==container) container.append(host);
    observer.observe(field);
    observer.observe(bar);
    place();
  }
  // Inside an open shadow root, the document selection does not see the editor's text.
  const selectionFor=el=>el.getRootNode().getSelection?.() || el.ownerDocument.getSelection();
  function capture(el){
    if(standard(el)){
      const a=el.selectionStart,b=el.selectionEnd;
      return {value:el.value,a,b,selected:el.value.slice(a,b)};
    }
    const sel=selectionFor(el);
    let range=sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer)
      ? sel.getRangeAt(0).cloneRange() : null;
    if(!range && savedSelection?.el===el && savedSelection.value===el.textContent &&
       el.contains(savedSelection.range.commonAncestorContainer)) range=savedSelection.range.cloneRange();
    // An empty editor has only one safe insertion position.
    if(!range && !el.textContent){
      range=document.createRange();
      range.selectNodeContents(el);
      range.collapse(true);
    }
    if(!range) return;
    const before=range.cloneRange();
    before.selectNodeContents(el);
    before.setEnd(range.startContainer,range.startOffset);
    const value=el.textContent, start=before.toString().length, selected=range.toString();
    return {range,value,start,selected,head:value.slice(0,start),tail:value.slice(start+selected.length)};
  }
  // Rich editors may rebuild text nodes, so find our text again by character offset.
  function textRange(el,from,to){
    const range=document.createRange(), walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    let pos=0, started=false;
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      const end=pos+node.length;
      if(!started&&from<end){range.setStart(node,from-pos);started=true;}
      if(started&&to<=end){range.setEnd(node,to-pos);return range;}
      pos=end;
    }
  }
  const plain=text=>text.replace(/\u00a0/g,' ');
  // Replaces what this session has typed so far (or the original selection) with text.
  // Returns false, leaving the field alone, if someone else has changed it.
  // Editors such as Lexical read selection changes and apply edits a moment later.
  const settle=()=>new Promise(resolve=>setTimeout(resolve,30));
  function sameSelection(sel,range){
    if(!sel?.rangeCount) return false;
    const actual=sel.getRangeAt(0);
    return actual.startContainer===range.startContainer && actual.startOffset===range.startOffset &&
      actual.endContainer===range.endContainer && actual.endOffset===range.endOffset;
  }
  async function write(s,text,undo=false){
    const valid=()=>session===s && (!s.discarding||undo) && enabled &&
      !document.hidden && document.hasFocus() && focused()===s.el;
    if(!valid()) return false;
    const el=s.el, mark=s.mark, first=s.written===null;
    // Pauses add line breaks. Only a textarea can take them as plain text.
    if(!(el instanceof HTMLTextAreaElement)) text=text.replace(/\s*\n\s*/g,' ');
    if(standard(el)){
      const wrap=middle=>mark.value.slice(0,mark.a)+middle+mark.value.slice(mark.b);
      const current=first?mark.value:wrap(s.written), value=wrap(text);
      const end=first?mark.b:mark.a+s.written.length;
      if(el.value!==current || el.selectionStart!==(first?mark.a:end) || el.selectionEnd!==end) return false;
      if(el.maxLength>=0 && value.length>el.maxLength) return false;
      el.setSelectionRange(mark.a,end);
      // Native replacement retains browser undo on supported inputs.
      if(!(text?document.execCommand('insertText',false,text):document.execCommand('delete'))){
        if(el.value!==current) return false;
        el.setRangeText(text,mark.a,end,'end');
        el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));
      }
      if(el.value!==value) return false;
    } else {
      const current=first?mark.value:mark.head+s.written+mark.tail;
      if(plain(el.textContent)!==plain(current)) return false;
      const range=first?mark.range:textRange(el,mark.start,mark.start+s.written.length);
      if(!range||!el.contains(range.commonAncestorContainer)) return false;
      const sel=selectionFor(el);
      if(first){
        if(sel.rangeCount && !sameSelection(sel,range)) return false;
      }else{
        const caret=range.cloneRange();
        caret.collapse(false);
        if(!sameSelection(sel,caret) && !(undo && sameSelection(sel,range))) return false;
      }
      // The browser's selection range is live. Snapshot its endpoints separately.
      const expected={startContainer:range.startContainer,startOffset:range.startOffset,
        endContainer:range.endContainer,endOffset:range.endOffset};
      sel.removeAllRanges();
      sel.addRange(range);
      await settle();
      if(!valid() || plain(el.textContent)!==plain(current) ||
         !el.contains(expected.startContainer) || !el.contains(expected.endContainer) ||
         !sameSelection(selectionFor(el),expected)) return false;
      if(!(text?document.execCommand('insertText',false,text):document.execCommand('delete'))) return false;
      await settle();
      if(plain(el.textContent)!==plain(mark.head+text+mark.tail)) return false;
    }
    s.written=text;
    return true;
  }
  function close(){
    clearTimeout(hide);
    clearInterval(timer);
    session=null;
    fallback='';
    bar.hidden=true;
    preview.textContent='';
    refresh();
  }
  function message(text,copy=''){
    clearInterval(timer);
    session=null;
    fallback=copy;
    mic.hidden=true;
    bar.hidden=false;
    preview.textContent=copy;
    status.textContent=text;
    stop.hidden=!copy;
    stop.disabled=false;
    stop.textContent='Copy';
    place();
    if(!copy) hide=setTimeout(close,4000);
  }
  function send(kind,s){
    return chrome.runtime.sendMessage({target:'router',kind,id:s.id});
  }
  function abort(){
    if(session){
      send('cancel',session).catch(()=>{});
    }
    close();
  }
  // Writes are asynchronous, so run them one at a time.
  function enqueue(s,task){
    s.queue=s.queue.then(task).catch(()=>{s.live=false;});
  }
  // Esc undoes the dictated text. Other interruptions keep it.
  function discard(){
    const s=session;
    if(!s) return close();
    if(s.discarding) return;
    s.discarding=true;
    send('cancel',s).catch(()=>{});
    enqueue(s,async()=>{
      try{
        if(s.written!==null) await write(s,s.mark.selected,true);
      }finally{
        if(session===s) close();
      }
    });
  }
  async function begin(){
    if(!enabled||session||!bar.hidden||document.hidden) return;
    refresh();
    if(!field) return;
    const mark=capture(field);
    if(!mark){
      console.debug('nAvanIt: SELECTION_UNAVAILABLE');
      return message('Place the cursor in the editor first.');
    }
    const s=session={el:field,mark,written:null,live:true,queue:Promise.resolve(),
      id:crypto.getRandomValues(new Uint32Array(4)).join('-'),seen:Date.now()};
    mic.hidden=true;
    bar.hidden=false;
    status.textContent='Preparing…';
    stop.hidden=false;
    stop.disabled=true;
    stop.textContent='Stop';
    preview.textContent='';
    bars.forEach(b=>b.style.height='4px');
    place();
    timer=setInterval(()=>{
      const stale=Date.now()-s.seen>12000;
      if(!eligible(s.el) || stale || !host.isConnected) return abort();
      if(s.started&&!s.finishing){
        const t=Math.floor((Date.now()-s.started)/1000);
        status.textContent='Listening '+Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
      }
    },300);
    try {
      const r=await send('start',s);
      if(session!==s) {if(r?.ok) send('cancel',s).catch(()=>{});return;}
      if(!r?.ok && !r?.needsPermission) message(r?.error||'Could not start local recognition.');
    }catch{
      if(session===s) message('Could not start. Reload this page and try again.');
    }
  }
  async function finish(){
    if(fallback){
      try {await navigator.clipboard.writeText(fallback);close();}
      catch{status.textContent='Select the text and copy manually.';}
      return;
    }
    if(!session?.started||session.finishing) return;
    session.finishing=true;
    stop.disabled=true;
    status.textContent='Finishing…';
    try {await send('stop',session);}
    catch{abort();}
  }
  chrome.runtime.onMessage.addListener((m,_,reply)=>{
    if(m.kind==='toggle'){
      // Every frame gets the shortcut; only the recording or focused one acts.
      if(!session){
        const el=activeElement();
        if(!document.hasFocus()||el instanceof HTMLIFrameElement||el instanceof HTMLFrameElement) return;
      }
      if(session) finish(); else begin();
      reply({ok:true});return;
    }
    if(m.kind==='permission-granted'){
      if(permissionResume?.id===m.id){
        permissionResume.granted=true;
        resumeAfterPermission();
      }
      reply({alive:true});return;
    }
    if(!session||session.discarding||m.id!==session.id){reply({alive:false});return;}
    if(m.kind==='permission-pending'){
      permissionResume={id:session.id,el:session.el,mark:session.mark,granted:false};
      reply({alive:true});return;
    }
    session.seen=Date.now();
    reply({alive:true});
    switch(m.kind){
      case 'listening': session.started=Date.now();stop.disabled=false;status.textContent='Listening 0:00';break;
      case 'preview': {
        const s=session;
        s.latest=m.text;
        enqueue(s,async()=>{
          // Skip text that a newer preview has already replaced.
          if(session!==s||s.discarding||s.latest!==m.text) return;
          if(s.live){
            s.live=await write(s,m.text).catch(()=>false);
            if(!s.live) console.debug('nAvanIt: PREVIEW_MODE_ACTIVATED');
          }
          // The separate preview appears only if the field cannot be typed into.
          if(!s.live&&session===s){preview.textContent=m.text;preview.scrollTop=preview.scrollHeight;}
          place();
        });
        break;
      }
      case 'meter': bars.forEach((b,i)=>b.style.height=(4+[10,16,22,14,9][i]*m.level)+'px');break;
      case 'finishing':
        session.finishing=true;
        stop.disabled=true;
        status.textContent=m.lag?'Recognition fell behind. Finishing captured audio…':'Finishing…';
        break;
      case 'auto-stop': finish();break;
      case 'cancelled': close();break;
      case 'error': message(m.text);break;
      case 'final': {
        const s=session;
        enqueue(s,async()=>{
          if(session!==s||s.discarding) return;
          if(!m.text.trim()) return s.written===null?message('No speech detected.'):close();
          const ok=s.live && await write(s,m.text).catch(()=>false);
          if(session!==s||s.discarding) return;
          if(ok) close(); else message(s.written===null?'Copy your dictation':'Copy all (some is already typed)',m.text);
        });
        break;
      }
    }
  });
  function resumeAfterPermission(){
    const pending=permissionResume;
    if(!pending?.granted || document.hidden || !document.hasFocus()) return;
    permissionResume=null;
    const el=pending.el, mark=pending.mark;
    if(!eligible(el) || focused()!==el) return;
    if(standard(el)){
      if(el.value!==mark.value || el.selectionStart!==mark.a || el.selectionEnd!==mark.b) return;
    }else{
      const sel=selectionFor(el);
      if(el.textContent!==mark.value || !sel?.rangeCount ||
         !el.contains(sel.getRangeAt(0).commonAncestorContainer) ||
         sel.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START,mark.range) ||
         sel.getRangeAt(0).compareBoundaryPoints(Range.END_TO_END,mark.range)) return;
    }
    if(session) close();
    begin();
  }
  const listeners=[
    [document,'selectionchange',()=>{
    if(session) return;
    const el=focused(), sel=el && selectionFor(el);
    if(el && !standard(el) && sel?.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer))
      savedSelection={el,value:el.textContent,range:sel.getRangeAt(0).cloneRange()};
  },false],
    [document,'focusin',()=>{if(!session) {refresh();requestAnimationFrame(refresh);}},true],
    [document,'pointerup',()=>{if(!session) requestAnimationFrame(refresh);},true],
    [document,'focusout',()=>setTimeout(refresh,0),true],
    [document,'keyup',()=>{if(!session) setTimeout(refresh,0);},true],
    [document,'keydown',e=>{
    if(e.isTrusted && e.key==='Escape'&&!bar.hidden){e.preventDefault();e.stopPropagation();discard();}
  },true],
    [window,'focus',()=>{
      if(inFrame) refresh();
      resumeAfterPermission();
    },false],
    [window,'blur',()=>{if(session) abort();else if(inFrame) refresh();},false],
    [document,'visibilitychange',()=>{if(document.hidden) abort();},false],
    [window,'pagehide',abort,false],
    [window,'resize',layout,false],
    [document,'scroll',layout,true]
  ];
  // Adding the same function twice does nothing, so this is safe to repeat.
  function listen(){
    for(const [target,type,fn,capture] of listeners) target.addEventListener(type,fn,capture);
    for(const [button,fn] of [[mic,begin],[stop,finish]]){
      button.onmousedown=e=>e.preventDefault();
      button.onclick=e=>{if(e.isTrusted) fn();};
    }
  }
  listen();
  // Editors such as TinyMCE rewrite their iframe, which silently removes all listeners.
  if(inFrame){
    // TinyMCE can install or enable its body after the frame has gained focus.
    // Watch the document structure and editability, never the user's typing.
    let pageRoot,body;
    const structure=new MutationObserver(syncEditor);
    function syncEditor(){
      if(pageRoot!==document.documentElement || body!==document.body){
        pageRoot=document.documentElement;
        body=document.body;
        structure.disconnect();
        structure.observe(document,{childList:true});
        if(pageRoot) structure.observe(pageRoot,{childList:true});
        if(body) structure.observe(body,{attributes:true,attributeFilter:['contenteditable']});
        listen();
        savedSelection=permissionResume=null;
        if(session || !bar.hidden) abort();
      }
      if(session && !eligible(session.el)) abort();
      refresh();
    }
    syncEditor();
  }
  chrome.storage.local.get({enabled:true}).then(p=>{enabled=p.enabled;refresh();});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && changes.enabled){
      enabled=changes.enabled.newValue;
      if(!enabled) abort(); else refresh();
    }
  });
})();
