/* ---------- Win-back: notice when a visitor starts an inquiry or a deposit and bails ----------
   Works on every in-frame form (.svf form): Start a project, service intake, holiday claim, Ascent claims.
   - Saved progress: what they type is kept on their device (localStorage "pd-wb-drafts", 14 days). Opening the same form again
     fills it back in ("Picked up where you left off").
   - Leave nudge: pressing Back with something typed, or (desktop) moving the mouse up out of the page, shows one small card:
     keep going or leave. Once per form opening; the exit-intent one once per visit.
   - Return card: on a later visit (or exit intent with nothing open) a card offers to finish the saved form, or, when the service
     intake was sent but the Stripe button was never tapped, to pay the deposit.
   - Follow-up: when they typed a valid email and leave without sending, the typed answers go to the Webflow inbox once, marked
     UNFINISHED INQUIRY. The email field says so under it. Set FOLLOWUP=false to turn this part off.
   - GA: form_start, form_abandon, form_resume, followup_saved, winback_shown, winback_click.
   Needs live.js (window.pdForm, window.pdOnEv). */
(function(){
const FOLLOWUP=true;
const DAY=864e5,KEEP=14*DAY,DK="pd-wb-drafts",PK="pd-wb-deposit",SK="pd-wb-sent";
const H=document.documentElement,screenEl=document.getElementById("screen");
const ev=(n,p)=>{try{window.pdEv&&window.pdEv(n,p||{})}catch(_){}};
const e=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const jget=k=>{try{return JSON.parse(localStorage.getItem(k)||"null")}catch(_){return null}};
const jset=(k,v)=>{try{v==null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch(_){}};
const okEmail=s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s||"").trim());
const saleOn=()=>!!document.querySelector('.rail-btn[data-sec="sale"]');

const css=document.createElement("style");css.textContent=`
.svu-d.svf{position:relative}
.wb-note{font-family:var(--font-mono);font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-soft);display:flex;gap:10px;align-items:center;margin:0 0 12px}
.wb-note button{font:inherit;color:var(--ink);background:none;border:0;border-bottom:1px solid var(--line);padding:0;cursor:pointer;letter-spacing:inherit;text-transform:inherit}
.wb-help{text-transform:none!important;letter-spacing:0!important;font-family:var(--font-ui,inherit)!important;font-size:11px!important;color:var(--ink-soft);line-height:1.4;margin:3px 0 0!important}
.wb-card{position:absolute;z-index:40;left:50%;bottom:clamp(16px,6vh,48px);transform:translateX(-50%);width:min(360px,calc(100% - 32px));box-sizing:border-box;background:var(--bg);color:var(--ink);border:1px solid var(--ink);border-radius:16px;padding:16px 16px 14px;box-shadow:0 18px 50px rgba(0,0,0,.22);animation:wbIn .35s var(--ease-out,ease)}
.wb-card.in-form{bottom:12px}
@keyframes wbIn{from{opacity:0;transform:translate(-50%,12px)}to{opacity:1;transform:translate(-50%,0)}}
.wb-card .wb-k{font-family:var(--font-mono);font-size:9.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-soft);margin:0 0 6px}
.wb-card h4{font-family:var(--font-display);font-weight:900;text-transform:uppercase;font-size:1.35rem;line-height:1;margin:0 0 8px}
.wb-card p{font-size:12.5px;line-height:1.45;color:var(--ink-soft);margin:0 0 12px}
.wb-card p b{color:var(--ink)}
.wb-card .wb-a{display:flex;gap:8px;flex-wrap:wrap}
.wb-card .wb-a a,.wb-card .wb-a button{display:inline-flex;align-items:center;height:34px;padding:0 16px;border-radius:999px;font:inherit;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none;border:1px solid var(--ink);background:none;color:var(--ink)}
.wb-card .wb-a .p{background:var(--ink);color:var(--bg)}
.wb-card .wb-x{position:absolute;top:8px;right:8px;width:28px;height:28px;border-radius:50%;border:0;background:none;color:var(--ink-soft);font-size:16px;cursor:pointer}
@media (max-width:720px){.wb-card:not(.in-form){bottom:auto;top:clamp(118px,16vh,140px)}}
`;document.head.appendChild(css);

/* ---- which form is this ---- */
function info(f){
  const host=f.closest(".svf");if(!host)return null;
  if(host.classList.contains("svu-d")){const li=document.querySelector(".svu-list li.on .nm"),t=li?li.textContent.trim():"Service";return {key:"svc:"+t,label:t+" form",kind:"svc",title:t,host}}
  const h=host.querySelector("h3.pdfp-h"),t=h?h.textContent.trim():"Inquiry";
  const sale=/holiday/i.test((host.querySelector(".st0")||{}).textContent||"");
  return {key:(sale?"sale:":"panel:")+t,label:sale?"holiday claim":t.toLowerCase().replace(/^start your project$/,"project inquiry"),kind:sale?"sale":/start your project|custom graphic|gift card/i.test(t)?"contact":"other",title:t,host};
}
const named=f=>[...f.elements].filter(el=>el.name&&el.type!=="submit"&&el.name!=="agree"&&el.name!=="cf-turnstile-response");
function snapshot(f){
  const o={};named(f).forEach(el=>{if(el.type==="checkbox"){if(el.checked)(o[el.name]=o[el.name]||[]).push(el.value)}else if(String(el.value).trim())o[el.name]=el.value});return o;
}
function restore(f,d){
  named(f).forEach(el=>{const v=d[el.name];if(v==null)return;if(el.type==="checkbox")el.checked=[].concat(v).includes(el.value);else el.value=v});
}
function labelOf(el){
  const fs=el.closest("fieldset"),l=fs&&fs.querySelector("legend");if(l)return l.textContent.trim();
  const lb=el.closest("label"),sp=lb&&lb.querySelector("span");return sp?sp.textContent.replace(/\*/g,"").trim():el.name;
}
function lines(f){
  const seen=new Set(),out=[];
  named(f).forEach(el=>{if(seen.has(el.name))return;seen.add(el.name);
    const v=el.type==="checkbox"?[...f.querySelectorAll(`input[name="${el.name}"]:checked`)].map(x=>x.value).join(", "):String(el.value).trim();
    if(v)out.push(`${labelOf(el)}: ${v}`)});
  return out;
}

/* ---- per-form state ---- */
const S=new Map();let lastSubmit=null,exitShown=false;
function drafts(){const d=jget(DK)||{},now=Date.now();Object.keys(d).forEach(k=>{if(!d[k]||now-d[k].t>KEEP)delete d[k]});return d}
function saveDraft(st){const d=drafts(),v=snapshot(st.f);if(Object.keys(v).length)d[st.i.key]={t:Date.now(),v,i:{kind:st.i.kind,title:st.i.title,label:st.i.label}};else delete d[st.i.key];jset(DK,d)}
function dropDraft(key){const d=drafts();delete d[key];jset(DK,d)}
const typed=st=>st.started&&Object.keys(snapshot(st.f)).some(k=>!st.pre[k]||String(st.pre[k])!==String(snapshot(st.f)[k]));

function attach(f){
  if(S.has(f))return;const i=info(f);if(!i)return;
  const st={f,i,started:false,sent:false,nudged:false,g:null,pre:snapshot(f)};S.set(f,st);
  const d=drafts()[i.key];
  if(d&&Object.keys(d.v).length){restore(f,d.v);st.started=true;st.pre={};
    const n=document.createElement("div");n.className="wb-note";n.innerHTML=`<span>Picked up where you left off</span><button type="button">Start over</button>`;
    f.parentNode.insertBefore(n,f);n.querySelector("button").addEventListener("click",x=>{x.stopPropagation();f.reset();dropDraft(i.key);st.started=false;n.remove()});
    ev("form_resume",{form:i.key});}
  const em=f.elements.email;
  if(FOLLOWUP&&em&&window.pdForm&&pdForm.live!==undefined){const lb=em.closest("label");if(lb&&!lb.querySelector(".wb-help")){const h=document.createElement("span");h.className="wb-help";h.textContent="Saved as you type. If you leave before sending, we may email you once to help you finish.";lb.appendChild(h)}}
  f.addEventListener("input",()=>{if(!st.started){st.started=true;ev("form_start",{form:i.key})}
    if(FOLLOWUP&&!st.g&&window.pdForm&&pdForm.live){const s=document.createElement("div");s.style.cssText="position:absolute;width:0;height:0;overflow:hidden";f.appendChild(s);st.g=pdForm.guard(s)}
    clearTimeout(st.tt);st.tt=setTimeout(()=>saveDraft(st),400)});
  f.addEventListener("change",()=>{clearTimeout(st.tt);st.tt=setTimeout(()=>saveDraft(st),100)});
}
function abandon(st,why){
  if(st.done||st.sent)return;st.done=true;clearTimeout(st.tt);
  if(!typed(st))return;
  saveDraft(st);const v=snapshot(st.f);
  ev("form_abandon",{form:st.i.key,how:why,fields_filled:Object.keys(v).length,has_email:okEmail(v.email)?1:0});
  followUp(st,v);
}
function followUp(st,v){
  if(!FOLLOWUP||!window.pdForm||!pdForm.live||!okEmail(v.email))return;
  const sent=jget(SK)||{},id=st.i.key+"|"+v.email.trim().toLowerCase();
  if(sent[id]&&Date.now()-sent[id]<KEEP)return;
  const name=v.name||[v.first,v.last].filter(Boolean).join(" ")||"(no name)";
  const msg=[`UNFINISHED INQUIRY: ${st.i.title.toUpperCase()}`,"","They started this form and left without sending it. These are the answers they had typed:","",...lines(st.f),"",`Page: ${location.href}`,`Left: ${new Date().toLocaleString("en-US",{timeZone:"America/New_York"})} ET`].join("\n");
  if(pdForm.sendKeep({Name:name,Email:v.email.trim(),Business:v.business||v.brand||"",Website:v.website||"",Message:msg},st.g&&st.g.token())){
    sent[id]=Date.now();jset(SK,sent);ev("followup_saved",{form:st.i.key});}
}

/* ---- watch forms appear and go away ---- */
let q=0;
function scan(){q=0;
  document.querySelectorAll(".svf form").forEach(attach);
  S.forEach((st,f)=>{if(!f.isConnected){S.delete(f);abandon(st,"closed")}});
}
new MutationObserver(()=>{if(!q)q=requestAnimationFrame(scan)}).observe(document.body,{childList:true,subtree:true});
scan();
document.addEventListener("submit",x=>{lastSubmit=x.target},true);

/* sent forms: clear the draft; a sent service intake waits for its deposit */
window.pdOnEv=function(n,p){
  if(n==="form_submit"){const st=lastSubmit&&S.get(lastSubmit);if(st){st.sent=true;dropDraft(st.i.key)}
    if(p.form==="service_intake")setTimeout(()=>{const a=document.querySelector('.svf .done a[href*="buy.stripe.com"]');if(!a)return;jset(PK,{svc:p.service||"",link:a.href,t:Date.now(),email:st?snapshot(st.f).email||"":""})},60);}
  if(n==="begin_checkout"){const d=jget(PK);if(d){d.clicked=Date.now();jset(PK,d)}}
};

/* ---- cards ---- */
let card=null;
function closeCard(){if(card){card.remove();card=null}}
function showCard({k,h,p,acts,inForm,host,kind}){
  closeCard();const c=document.createElement("div");c.className="wb-card"+(inForm?" in-form":"");c.setAttribute("role","dialog");c.setAttribute("aria-label",h);
  c.innerHTML=`<button type="button" class="wb-x" aria-label="Close">×</button><div class="wb-k">${k}</div><h4>${h}</h4><p>${p}</p><div class="wb-a"></div>`;
  const row=c.querySelector(".wb-a");
  acts.forEach(a=>{const b=document.createElement(a.href?"a":"button");b.textContent=a.t;if(a.p)b.className="p";if(a.href){b.href=a.href;b.target="_blank";b.rel="noopener"}else b.type="button";
    b.addEventListener("click",x=>{x.stopPropagation();ev("winback_click",{kind,action:a.id});closeCard();a.fn&&a.fn()});row.appendChild(b)});
  c.querySelector(".wb-x").addEventListener("click",x=>{x.stopPropagation();ev("winback_click",{kind,action:"close"});closeCard()});
  ["pointerdown","touchstart","touchmove","wheel","keydown","keyup"].forEach(t=>c.addEventListener(t,x=>{x.stopPropagation();if(t==="keydown"&&x.key==="Escape")closeCard()},{passive:true}));
  (host||screenEl||document.body).appendChild(c);card=c;ev("winback_shown",{kind});
}
function leaveNudge(st,leave,how){
  st.nudged=true;
  const sale=saleOn()&&st.i.kind!=="svc"&&st.i.kind!=="other";
  showCard({kind:"leave_"+how,inForm:true,host:st.i.host,k:st.i.kind==="svc"?"Deposit required · "+e(st.i.title):"Before you go",h:"Leave without sending?",
    p:`What you typed is saved on this device, so you can finish any time.${sale?" <b>Holiday prices end after New Year's Day.</b>":""}`,
    acts:[{id:"keep",t:"Keep going",p:1,fn:()=>{const el=st.f.querySelector("[aria-invalid],input:not([type=checkbox]):placeholder-shown,textarea:placeholder-shown,select")||st.f.elements[0];try{el&&el.focus({preventScroll:false})}catch(_){}}},{id:"leave",t:"Leave",fn:leave}]});
}
/* Back with something typed: ask once */
document.addEventListener("click",x=>{
  const b=x.target.closest&&x.target.closest(".svf-back");if(!b||b.dataset.wbGo)return;
  const host=b.closest(".svf"),f=host&&host.querySelector("form"),st=f&&S.get(f);
  if(!st||st.sent||st.nudged||!typed(st))return;
  x.preventDefault();x.stopPropagation();x.stopImmediatePropagation();
  leaveNudge(st,()=>{b.dataset.wbGo="1";b.click();delete b.dataset.wbGo},"back");
},true);

/* return card: a saved form, or a deposit that was never started */
function pending(){
  const d=jget(PK);if(d&&!d.clicked&&Date.now()-d.t<KEEP)return {dep:d};
  const ds=drafts(),k=Object.keys(ds).sort((a,b)=>ds[b].t-ds[a].t)[0];return k?{key:k,draft:ds[k]}:null;
}
function reopen(key,dr){
  const i=dr.i||{};const rail=s=>{const r=document.querySelector(`.rail-btn[data-sec="${s}"]`);if(r)r.click();return !!r};
  if(i.kind==="svc"){rail("services");setTimeout(()=>{const li=[...document.querySelectorAll(".svu-list li")].find(l=>l.textContent.trim().toLowerCase()===String(i.title).toLowerCase());if(li)li.click();
    setTimeout(()=>{const g=document.querySelector(".svu-go");if(g)g.click()},650)},650);return}
  if(i.kind==="sale"&&rail("sale"))return;
  if(window.pdOpenContact&&i.kind!=="other")return pdOpenContact(i.title==="Start your project"?"Start your project":i.title,"");
}
function returnCard(how){
  if(card||[...S.values()].some(st=>!st.sent&&st.f.isConnected&&st.started))return false;
  const p=pending();if(!p)return false;
  if(p.dep){const d=p.dep;showCard({kind:"deposit_"+how,k:"Deposit required"+(d.svc?" · "+e(d.svc):""),h:"Your deposit is still waiting",
      p:`We got your ${d.svc?"<b>"+e(d.svc)+"</b> ":""}project details. Pay the deposit to lock in your consultation.`,
      acts:[{id:"pay",t:"Pay deposit on Stripe ↗",p:1,href:d.link,fn:()=>{d.clicked=Date.now();jset(PK,d);ev("begin_checkout",{item:(d.svc||"Service")+" deposit",currency:"USD",from:"winback"})}},{id:"later",t:"Later",fn:()=>{d.snooze=Date.now();jset(PK,d)}}]});
    ev("deposit_pending",{service:d.svc||""});return true}
  const dr=p.draft,i=dr.i||{};
  showCard({kind:"resume_"+how,k:how==="exit"?"Before you go":"Welcome back",h:"Pick up where you left off",
    p:`Your ${e(i.label||"form")} is saved on this device.${saleOn()&&i.kind!=="svc"?" <b>Holiday prices end after New Year's Day.</b>":""}`,
    acts:[{id:"finish",t:"Finish it",p:1,fn:()=>reopen(p.key,dr)},{id:"later",t:"Not now"}]});
  return true;
}
/* desktop exit intent: mouse leaves through the top of the window */
document.addEventListener("mouseout",x=>{
  if(exitShown||x.relatedTarget||x.clientY>8||matchMedia("(pointer:coarse)").matches)return;
  const st=[...S.values()].find(s=>s.f.isConnected&&!s.sent&&!s.nudged&&typed(s));
  if(st){exitShown=true;leaveNudge(st,()=>{},"exit");return}
  if(returnCard("exit"))exitShown=true;
});
/* the page is closing: count it and send the follow-up */
addEventListener("pagehide",()=>{S.forEach(st=>{if(st.f.isConnected)abandon(st,"left_site")})});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")S.forEach(st=>{if(st.started&&!st.sent)saveDraft(st)})});
/* a later visit: offer it once, after the intro has settled; ?winback=1 shows it now (preview) */
const first=!sessionStorage.getItem("pd-wb-seen");try{sessionStorage.setItem("pd-wb-seen","1")}catch(_){}
const force=/[?&]winback=1/.test(location.search);
if(first||force)setTimeout(()=>{const d=jget(PK);if(!force&&d&&d.snooze&&Date.now()-d.snooze<DAY)return;returnCard("return")},force?1200:H.classList.contains("pd-intro")?6500:3500);
window.pdWinback={pending,returnCard,drafts};
})();
