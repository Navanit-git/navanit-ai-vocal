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
      #cancel{background:#ffffff1a;width:34px;height:34px;font-size:19px}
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
      <button id="stop">Stop</button>
      <button id="cancel" title="Cancel (Esc)" aria-label="Cancel dictation">×</button></div>
      <div id="preview"></div>
    </section>`;
  const $=q=>root.querySelector(q);
  const mic=$('#mic'), bar=$('section'), status=$('#status'), preview=$('#preview'),
    stop=$('#stop'), cancel=$('#cancel'), bars=[...root.querySelectorAll('i')];
  let field, session, enabled=false, timer, hide, frame, fallback='';
  const standard=el=>el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
  function eligible(el){
    if(!el || !el.isConnected || el.closest('[inert],[aria-disabled=true],[aria-readonly=true],[aria-hidden=true]')) return false;
    if(standard(el)){
      if(el.inputMode==='numeric'||el.inputMode==='decimal') return false;
      if(el.readOnly||el.matches(':disabled')||!['text','search','textarea'].includes(el.type)) return false;
    } else if(!el.isContentEditable) return false;
    const hints=['autocomplete','name','id','aria-label','placeholder'].map(a=>el.getAttribute(a)||'').join(' ');
    if(/password|passcode|one-time-code|\botp\b|\bcvv\b|\bcvc\b|cc-|credit.?card|card.?number|security.?code|secret|api.?key|\bpin\b/i.test(hints)) return false;
    return getComputedStyle(el).webkitTextSecurity==='none' || !getComputedStyle(el).webkitTextSecurity;
  }
  function focused(){
    let el=document.activeElement;
    while(el?.shadowRoot?.activeElement) el=el.shadowRoot.activeElement;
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
    field=enabled?focused():null;
    observer.disconnect();
    if(!field){host.remove();return;}
    if(!host.isConnected) document.documentElement.append(host);
    observer.observe(field);
    observer.observe(bar);
    place();
  }
  function capture(el){
    if(standard(el)) return {value:el.value,a:el.selectionStart,b:el.selectionEnd};
    const sel=getSelection();
    if(!sel.rangeCount||!el.contains(sel.getRangeAt(0).commonAncestorContainer)) return;
    return {range:sel.getRangeAt(0).cloneRange(),value:el.textContent};
  }
  function insert(s,text){
    const el=s.el, mark=s.mark;
    if(!eligible(el)||focused()!==el||document.hidden||!document.hasFocus()) return false;
    if(standard(el)){
      if(el.value!==mark.value||el.selectionStart!==mark.a||el.selectionEnd!==mark.b) return false;
      const value=mark.value.slice(0,mark.a)+text+mark.value.slice(mark.b);
      if(el.maxLength>=0 && value.length>el.maxLength) return false;
      // Native replacement retains browser undo on supported inputs.
      if(document.execCommand('insertText',false,text)) return el.value===value;
      if(el.value!==mark.value) return false;
      el.setRangeText(text,mark.a,mark.b,'end');
      el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));
      return el.value===value;
    }
    const sel=getSelection();
    if(el.textContent!==mark.value||!sel.rangeCount||!el.contains(mark.range.commonAncestorContainer)) return false;
    const live=sel.getRangeAt(0);
    if(live.compareBoundaryPoints(Range.START_TO_START,mark.range) ||
       live.compareBoundaryPoints(Range.END_TO_END,mark.range)) return false;
    return document.execCommand('insertText',false,text);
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
    if(session) send('cancel',session).catch(()=>{});
    close();
  }
  async function begin(){
    if(!enabled||session||!bar.hidden||document.hidden) return;
    refresh();
    if(!field) return;
    const mark=capture(field);
    if(!mark) return message('Place the cursor in the editor first.');
    const s=session={el:field,mark,id:crypto.getRandomValues(new Uint32Array(4)).join('-'),seen:Date.now()};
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
      if(!eligible(s.el) || Date.now()-s.seen>12000 || !host.isConnected) return abort();
      if(s.started&&!s.finishing){
        const t=Math.floor((Date.now()-s.started)/1000);
        status.textContent='Listening '+Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
      }
    },300);
    try {
      const r=await send('start',s);
      if(session!==s) {if(r?.ok) send('cancel',s).catch(()=>{});return;}
      if(!r?.ok) message(r?.error||'Try reopening nAvanIt AI Vocal.');
    }catch{if(session===s) message('Reload this page and try again.');}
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
    try {await send('stop',session);} catch{abort();}
  }
  chrome.runtime.onMessage.addListener((m,_,reply)=>{
    if(m.kind==='toggle'){
      if(session) finish(); else begin();
      reply({ok:true});return;
    }
    if(!session||m.id!==session.id){reply({alive:false});return;}
    session.seen=Date.now();
    reply({alive:true});
    switch(m.kind){
      case 'listening': session.started=Date.now();stop.disabled=false;status.textContent='Listening 0:00';break;
      case 'preview': preview.textContent=m.text;preview.scrollTop=preview.scrollHeight;break;
      case 'meter': bars.forEach((b,i)=>b.style.height=(4+[10,16,22,14,9][i]*m.level)+'px');break;
      case 'finishing': session.finishing=true;stop.disabled=true;status.textContent='Finishing…';break;
      case 'cancelled': close();break;
      case 'error': message(m.text);break;
      case 'final': {
        const s=session;
        if(!m.text.trim()) return message('No speech detected.');
        let ok=false;
        try{ok=insert(s,m.text);}catch{}
        if(ok) close(); else message('Copy your dictation',m.text);
        break;
      }
    }
  });
  for(const [button,fn] of [[mic,begin],[stop,finish],[cancel,abort]]){
    button.onmousedown=e=>e.preventDefault();
    button.onclick=e=>{if(e.isTrusted) fn();};
  }
  document.addEventListener('focusin',()=>{if(!session) refresh();},true);
  document.addEventListener('focusout',()=>setTimeout(refresh,0),true);
  document.addEventListener('keydown',e=>{
    if(e.isTrusted && e.key==='Escape'&&!bar.hidden){e.preventDefault();e.stopPropagation();abort();}
  },true);
  window.addEventListener('blur',()=>{if(session) abort();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden) abort();});
  window.addEventListener('pagehide',abort);
  window.addEventListener('resize',layout);
  document.addEventListener('scroll',layout,true);
  chrome.storage.local.get({enabled:false}).then(p=>{enabled=p.enabled;refresh();});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && changes.enabled){
      enabled=changes.enabled.newValue;
      if(!enabled) abort(); else refresh();
    }
  });
})();
