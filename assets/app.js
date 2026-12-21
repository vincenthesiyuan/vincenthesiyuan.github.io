// Public GitHub Pages frontend. Private roadmap, profile and records are retrieved
// only after owner authentication. No identity credential or private text is built in.
import {createRadar} from "./radar.js";
import {createDevelopment} from "./workspace/development.js";
import {readWorkspace} from "./workspace/model.js";

const LOGIN="https://viho-career-roadmap.chiccastle64.chatgpt.site/api/github-login";
const googleHosted=document.documentElement.dataset.workspaceAuth==="google";
const API=googleHosted?"/api/tracker":"https://viho-workspace-api.chiccastle64.chatgpt.site/tracker";
const $=s=>document.querySelector(s);
const app=$("#app");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const attr=esc;
const nav=[["overview","总览","Overview","◫"],["development","个人发展","Development","◈"],["roadmap","发展路线","Roadmap","☑"],["daily","每日记录","Daily Journal","▤"],["monthly","月度复盘","Monthly Review","▦"],["radar","行业雷达","Industry Radar","◎"]];
const dateLocal=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const dayOf=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const labels={daily:"每日记录",monthly:"月度复盘"};
const S={token:"",googleSession:false,view:"overview",period:dateLocal(),tasks:[],logs:[],phases:[],profile:null,workspace:null,workspaceError:"",draft:null,dirty:false,busy:false,ready:false,error:"",notice:"",q:"",filter:"all",tagFilter:"",mobile:false,deletePending:false};
const storeKey="viho.session",stateKey="viho.login.state",expiredDraftKey="viho.expiredDraft";
let radar,development;
function clearAuth(){sessionStorage.removeItem(storeKey);S.token="";S.googleSession=false;S.ready=false;S.tasks=[];S.logs=[];S.phases=[];S.profile=null;S.workspace=null;S.workspaceError="";S.draft=null;S.dirty=false;radar=null;development?.clear();development=null;}
function isSignedIn(){return googleHosted?S.googleSession:Boolean(S.token);}
function acceptCallback(){const p=new URLSearchParams(location.hash.slice(1));if(!p.has("session"))return;
 const expected=sessionStorage.getItem(stateKey),token=p.get("session");sessionStorage.removeItem(stateKey);
 history.replaceState(null,"",location.pathname+location.search);
 if(expected&&expected===p.get("state")&&token&&token.length<3000){sessionStorage.setItem(storeKey,token);}
 else{sessionStorage.removeItem(storeKey);S.error="登录状态验证失败，请重新登录。";}
}
async function login(){
  if(googleHosted){
    if(S.busy)return;
    S.busy=true;
    try{
      const response=await fetch("/auth/google",{method:"POST",cache:"no-store",signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw new Error(response.status===503?"Google 登录尚未启用。":"暂时无法启动 Google 登录。");
      const {destination}=await response.json();
      if(new URL(destination).origin!=="https://accounts.google.com")throw new Error("Google 登录地址无效。");
      S.busy=false;
      location.assign(destination);
      return;
    }catch(error){
      S.error=error.message||"暂时无法启动 Google 登录。";
      S.busy=false;
      render();
      return;
    }
  }
  const state=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
  sessionStorage.setItem(stateKey,state);
  location.assign(LOGIN+"?state="+state);
}
async function logout(){
  if(!allowLeave())return;
  if(googleHosted){
    S.busy=true;
    const result=await fetch("/auth/logout",{method:"POST",cache:"no-store",signal:AbortSignal.timeout(10000)}).catch(()=>null);
    S.busy=false;
    if(!result?.ok){
      S.error="退出失败，请重试。";
      render();
      return;
    }
  }
  sessionStorage.removeItem(expiredDraftKey);
  clearAuth();
  S.error="";
  S.notice="";
  render();
  history.replaceState(null,"",location.pathname);
}
function empty(kind,period){return {kind,period,title:"",content:"",blockers:"",next:"",taskIds:[],updatedAt:""};}
function allTasks(){return S.phases.flatMap(p=>p.tasks)}
function routeTag(task){
  return String(task.tag??"").trim().replace(/^#+\s*/,"")||task.title;
}
function routeTagsByTask(tasks=allTasks()){
  return new Map(tasks.map(task=>[task.id,routeTag(task)]));
}
function linkedRouteTags(taskIds,tagsByTask){
  return [...new Set(taskIds.map(id=>tagsByTask.get(id)).filter(Boolean))];
}
function routeTagChips(tags){
  return tags.map(tag=>'<span class="route-tag">#'+esc(tag)+'</span>').join("");
}
function complete(id){return S.tasks.some(t=>t.taskId===id)}
function current(){return S.logs.find(l=>l.kind===S.view&&l.period===S.period)}
function selectDraft(){S.draft=structuredClone(current()||empty(S.view,S.period));S.dirty=false;S.deletePending=false}
function allowLeave(){return !S.busy&&!development?.isBusy()&&(!S.dirty||confirm("当前日志尚未保存，确定离开吗？"))&&(S.view!=="development"||!development||development.canLeave())}
function go(view,period,{taskFilter="all",tagFilter=""}={}){if(!nav.some(n=>n[0]===view)||!allowLeave())return false;S.view=view;S.period=period||(view==="monthly"?dateLocal().slice(0,7):dateLocal());S.q="";S.filter=taskFilter;S.tagFilter=tagFilter;S.mobile=false;S.dirty=false;S.deletePending=false;if(labels[view])selectDraft();history.replaceState(null,"","#"+view);render();window.scrollTo(0,0);return true;}
function periodChange(value){
  if(!value||value===S.period||!allowLeave())return false;
  S.period=value;
  selectDraft();
  render();
  return true;
}
function shift(delta){let d;if(S.view==="monthly"){const [y,m]=S.period.split("-").map(Number);d=new Date(Date.UTC(y,m-1+delta,1));periodChange(d.toISOString().slice(0,7));}else{d=new Date(S.period+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+delta);periodChange(d.toISOString().slice(0,10));}}
function expiredSessionError(){
  const draft=S.dirty?S.draft:null;
  const developmentDraft=development?.isDirty();
  if(draft){
    try{
      sessionStorage.setItem(expiredDraftKey,JSON.stringify(draft));
    }catch{
      sessionStorage.removeItem(storeKey);
      return new Error("会话已过期，浏览器无法暂存草稿。请先复制草稿，再退出并重新登录。");
    }
  }
  clearAuth();
  return new Error(draft?"会话已过期，重新登录后可继续编辑草稿。":developmentDraft?"会话已过期，未保存的年度计划草稿已清除，请重新登录并核对云端记录。":"会话已过期，请重新登录。");
}
function restoreExpiredDraft(){
  const saved=sessionStorage.getItem(expiredDraftKey);
  if(!saved)return false;
  sessionStorage.removeItem(expiredDraftKey);
  let draft;
  try{draft=JSON.parse(saved);}catch{return false;}
  if(!Object.hasOwn(labels,draft?.kind)||typeof draft.period!=="string"||!Array.isArray(draft.taskIds))return false;
  S.view=draft.kind;
  S.period=draft.period;
  S.draft=draft;
  S.dirty=true;
  S.deletePending=false;
  history.replaceState(null,"","#"+S.view);
  flash("已恢复未保存的草稿");
  return true;
}
async function api(payload){const r=await fetch(API,{method:payload===undefined?"GET":"POST",headers:{...(googleHosted?{}:{"Authorization":"Bearer "+S.token}),...(payload===undefined?{}:{"Content-Type":"application/json"})},...(payload===undefined?{}:{body:JSON.stringify(payload)}),cache:"no-store",credentials:googleHosted?"same-origin":"omit"});if(r.status===401)throw expiredSessionError();let data;try{data=await r.json()}catch{throw new Error("服务器暂时不可用，请稍后重试。")}if(!r.ok)throw Object.assign(new Error(data.error||"请求失败"),{status:r.status,currentRevision:data.currentRevision});return data;}
function applyTrackerData(data){
  if(!Array.isArray(data.phases)||!Array.isArray(data.tasks)||!Array.isArray(data.logs)||!data.profile)throw new Error("返回的数据不完整");
  let workspace=null,workspaceError="";
  try{workspace=readWorkspace(data)}catch(error){workspaceError=error.message;}
  Object.assign(S,{phases:data.phases,tasks:data.tasks,logs:data.logs,profile:data.profile,workspace,workspaceError,ready:true});
}
const developmentSnapshot=()=>({workspace:S.workspace,logs:S.logs,error:S.workspaceError});
async function developmentRequest(payload){
  try{return await api(payload)}catch(error){if(!isSignedIn()){S.error=error.message;render();}throw error;}
}
async function refreshDevelopment(){applyTrackerData(await developmentRequest());return developmentSnapshot();}
async function load(){S.busy=true;S.error="";render();try{applyTrackerData(await api());if(!restoreExpiredDraft()&&labels[S.view])selectDraft();}catch(e){S.error=e.message;}finally{S.busy=false;render();}}
function flash(s){S.notice=s;setTimeout(()=>{if(S.notice===s){S.notice="";const t=$(".toast");if(t)t.remove()}},3500)}
async function mutate(payload,apply){if(S.busy||!S.ready)return;S.busy=true;S.error="";render();try{const data=await api(payload);apply(data);flash("已同步到云端");}catch(e){S.error=e.message;}finally{S.busy=false;render();}}
const percent=()=>Math.round(S.tasks.filter(t=>allTasks().some(x=>x.id===t.taskId)).length/Math.max(1,allTasks().length)*100);
const total=()=>allTasks().length;
const progress=p=>'<div class="progress"><span style="width:'+p+'%"></span></div>';
const button=(label,action,value="",className="quiet")=>'<button type="button" class="'+className+'" data-action="'+action+'" data-value="'+attr(value)+'">'+label+'</button>';
const brand=()=>'<div class="brand"><div class="mark">V<span>.</span></div><div><strong>VIHO</strong><small>PERSONAL WORKSPACE</small></div></div>';
function loginView(){return '<div class="login-shell"><section class="login-card">'+brand()+'<div class="eyebrow">PERSONAL WEBSITE · OWNER WORKSPACE</div><h1>Viho | Personal Development</h1><p>3D scene understanding &amp; reconstruction.</p><p>个人职业路线、技术日志与月度复盘属于私人工作区，登录后可访问并同步进度。</p>'+(S.error?'<p class="login-error" role="alert">'+esc(S.error)+'</p>':'')+button(googleHosted?"使用 Google 登录":"登录个人工作区","login","","primary")+'<div class="notice">公开页面仅包含通用网站框架。私人路线和日志由服务器在身份验证后返回，不包含在公开仓库中。</div><div class="public-links"><a href="https://github.com/vincenthesiyuan" rel="noreferrer">GitHub</a></div></section></div>'}
function roadmap(compact=false){const active=S.phases.findIndex(p=>p.tasks.some(t=>!complete(t.id)));return '<div class="phases '+(compact?"compact":"")+'">'+S.phases.map((p,i)=>{const count=p.tasks.filter(t=>complete(t.id)).length;return '<section class="phase '+(i===active?"active-phase":"")+'"><div class="phase-head"><div class="phase-number">'+String(i+1).padStart(2,"0")+'</div><div class="phase-intro"><div class="eyebrow">'+esc(p.range)+" · "+esc(p.period)+'</div><h3>'+esc(p.title)+'</h3><p>'+esc(p.desc)+'</p></div><span class="state '+(count===p.tasks.length?"complete":i===active?"current":"")+'">'+(count===p.tasks.length?"完成":i===active?"进行中":"未开始")+' <b>'+count+"/"+p.tasks.length+'</b></span></div>'+progress(count/p.tasks.length*100)+'<div class="tasklist">'+p.tasks.map(t=>{const n=S.logs.filter(l=>l.kind==="daily"&&l.taskIds.includes(t.id)).length;return '<div class="task"><label class="'+(complete(t.id)?"checked":"")+'"><input type="checkbox" data-task="'+attr(t.id)+'" '+(complete(t.id)?"checked ":"")+(S.busy?"disabled":"")+'><span>'+esc(t.title)+'</span></label><div class="task-meta">'+button(esc("#"+routeTag(t)),"taglogs",routeTag(t),"route-tag")+(n?button(n+" 篇","tasklogs",t.id,"quiet micro"):"")+'</div></div>'}).join("")+'</div></section>'}).join("")+'</div>'}
function overview(){const p=S.profile,done=S.tasks.length,pc=percent(),recent=[...S.logs].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,4);const metric=(title,value,caption)=>'<div class="metric"><small>'+title+'</small><strong>'+value+'</strong><span>'+caption+'</span></div>';return '<section class="hero"><div class="hero-in"><div class="eyebrow green">CAREER ROADMAP</div><h1>'+esc(p.headline)+'</h1><p>'+esc(p.description)+'</p><div class="actions">'+button("查看发展路线","nav","roadmap","primary pale")+button("记录今日进展","nav","daily","outline-light")+'</div></div><div class="hero-metric"><div class="radial" style="background:conic-gradient(#a6f0ca '+pc+'%,#ffffff20 0)"><div><strong>'+pc+'%</strong><small>总进度</small></div></div><p>'+done+' / '+total()+' 项已完成</p></div></section><div class="metrics">'+metric("阶段目标",S.phases.filter(p=>p.tasks.every(t=>complete(t.id))).length+" / "+S.phases.length,"长期计划")+metric("已完成任务",done+" / "+total(),"勾选后自动同步")+metric("每日记录",S.logs.filter(l=>l.kind==="daily").length,"沉淀工程实践")+metric("月度复盘",S.logs.filter(l=>l.kind==="monthly").length,"持续调整方向")+'</div><div class="section-title"><div><div class="eyebrow">THE PLAN</div><h2>12 个月技术路线</h2></div>'+button("查看完整路线","nav","roadmap")+'</div>'+roadmap(true)+'<div class="section-title"><div><div class="eyebrow">LEARNING LOG</div><h2>近期技术日志</h2></div>'+button("全部记录","nav","daily")+'</div><div class="recent">'+(recent.length?recent.map(l=>'<button type="button" class="recent-item" data-action="entry" data-value="'+attr(l.kind+":"+l.period)+'"><div><span class="tag">'+labels[l.kind]+" · "+esc(l.period)+'</span><h3>'+esc(l.title)+'</h3><p>'+esc(l.content||l.next||l.blockers)+'</p></div>›</button>').join(""):'<div class="empty"><h3>从今天开始，记录每一次进步。</h3><p>把实验、学习笔记、问题和下一步行动沉淀在这里。</p>'+button("写第一篇日志","nav","daily","primary")+'</div>')+'</div><div class="section-title"><div><div class="eyebrow">FOCUS AREAS</div><h2>长期技术投入</h2></div></div><section class="focus-card"><div class="allocation">'+p.focus.map((x,i)=>'<span style="width:'+Number(x[1])+'%;background:'+["#197861","#4b9ca5","#db9c57","#8b79b2"][i%4]+'"></span>').join("")+'</div><div class="focus-grid">'+p.focus.map((x,i)=>'<div><i style="background:'+["#197861","#4b9ca5","#db9c57","#8b79b2"][i%4]+'"></i><span>'+esc(x[0])+'</span><b>'+esc(x[1])+'%</b></div>').join("")+'</div><p class="muted">建议用于学习与个人项目的时间分配，不是实际投入统计。</p></section>'}
function roadmapView(){const pc=percent();return '<div class="page-heading"><div class="eyebrow">CAREER DEVELOPMENT</div><h1>个人发展路线</h1><p>每个任务都可以勾选，并在日志中关联过程证据。</p></div><div class="road-summary"><div><strong>'+pc+'%</strong><span>总体完成率</span></div><div class="summary-bar">'+progress(pc)+'<span>'+S.tasks.length+' 项完成 · '+(total()-S.tasks.length)+' 项待完成</span></div></div><div class="section-title"><h2>阶段计划</h2><span class="muted">自动保存到云端</span></div>'+roadmap()+'<section class="long-term"><h2>五年方向</h2>'+S.profile.career.map(x=>'<div><b>'+esc(x[0])+'</b><span>'+esc(x[1])+'</span></div>').join("")+'</section>'}
function archiveItems(tagsByTask=routeTagsByTask()){
  const query=S.q.trim().toLowerCase();
  const list=S.logs
    .filter(log=>log.kind===S.view&&(S.filter==="all"||log.taskIds.includes(S.filter)))
    .map(log=>({log,tags:linkedRouteTags(log.taskIds,tagsByTask)}))
    .filter(({log,tags})=>{
      const searchable=[log.title,log.content,log.blockers,log.next,log.period,...tags.map(tag=>"#"+tag)];
      return (!S.tagFilter||tags.includes(S.tagFilter))&&searchable.join(" ").toLowerCase().includes(query);
    })
    .sort((a,b)=>b.log.period.localeCompare(a.log.period));
  return list.length?list.map(({log,tags})=>'<button type="button" class="archive-item '+(log.period===S.period?"selected":"")+'" data-action="period" data-value="'+attr(log.period)+'"><div class="archive-date">'+esc(log.period)+" · "+log.taskIds.length+' 个关联任务</div><strong>'+esc(log.title)+'</strong><p>'+esc(log.content||log.next||log.blockers)+'</p><div class="route-tags">'+routeTagChips(tags)+'</div><span class="archive-edit">编辑</span></button>').join(""):'<div class="archive-empty"><p>暂无符合条件的记录。</p><small>保存后会出现在这里。</small></div>';
}
function journalTaskPicker(draft,tagsByTask){
  const selected=new Set(draft.taskIds);
  return '<fieldset class="journal-tasks"><legend class="field-label">关联路线任务</legend>'+
    '<p class="muted route-tag-help">勾选任务后，日志会带上对应的路线标签。</p>'+
    '<div id="draft-route-tags" class="route-tags" aria-live="polite">'+routeTagChips(linkedRouteTags(draft.taskIds,tagsByTask))+'</div>'+
    '<div class="task-picker">'+S.phases.map(phase=>{
      const count=phase.tasks.filter(task=>selected.has(task.id)).length;
      return '<details '+(count?"open":"")+'><summary>'+esc(phase.title)+'<span>'+count+'/'+phase.tasks.length+'</span></summary>'+
        phase.tasks.map(task=>'<label><input type="checkbox" data-link="'+attr(task.id)+'" '+(selected.has(task.id)?"checked ":"")+(S.busy?"disabled":"")+'><span class="route-task-name">'+esc(task.title)+'</span>'+routeTagChips([tagsByTask.get(task.id)])+'</label>').join("")+'</details>';
    }).join("")+'</div></fieldset>';
}
function journal(){const d=S.draft||empty(S.view,S.period),monthly=S.view==="monthly",exists=!!current(),daily=S.logs.filter(l=>l.kind==="daily"&&l.period.startsWith(S.period.slice(0,7))),monthDone=S.tasks.filter(t=>dayOf(t.completedAt).startsWith(S.period.slice(0,7))).length;
const tasks=allTasks(),tagsByTask=routeTagsByTask(tasks),routeTags=[...new Set(tagsByTask.values())];
const field=(label,key,rows,max)=>'<label class="field-label">'+label+'<textarea name="'+key+'" rows="'+rows+'" maxlength="'+max+'" '+(S.busy?"disabled":"")+'>'+esc(d[key])+'</textarea></label>';
const stats=monthly?'<section class="month-stats">'+[["本月每日记录",daily.length,"篇"],["本月已完成任务",monthDone,"项"],["本月关联目标",new Set(daily.flatMap(l=>l.taskIds)).size,"项"],["累计路线进度",percent()+"%",""]].map(x=>'<div><small>'+x[0]+'</small><strong>'+x[1]+'</strong><span>'+x[2]+'</span></div>').join("")+'</section>':"";
return '<div class="page-heading"><div class="eyebrow">'+(monthly?"MONTHLY REFLECTION":"DAILY LEARNING LOG")+'</div><h1>'+labels[S.view]+'</h1><p>'+(monthly?"回顾成果、阻碍与下一月计划，让技术路线持续迭代。":"记录实验、学习和问题，积累每一天的工程证据。")+'</p></div>'+stats+'<div class="journal-layout"><section class="editor"><div class="editor-top"><div><div class="eyebrow">'+(exists?"EDIT ENTRY":"NEW ENTRY")+'</div><h2>'+(exists?"编辑":"新建")+labels[S.view]+'</h2></div><span id="draft-status" class="state '+(S.dirty?"current":exists?"complete":"")+'">'+(S.dirty?"未保存":exists?"已保存":"草稿")+'</span></div><div class="date-control">'+button("‹","shift","-1","icon-btn")+'<input type="'+(monthly?"month":"date")+'" id="period" aria-label="记录日期" value="'+attr(S.period)+'">'+button("›","shift","1","icon-btn")+button(monthly?"本月":"今天","today")+'</div><form id="journal-form"><label class="field-label">标题<input name="title" required maxlength="160" value="'+attr(d.title)+'" '+(S.busy?"disabled":"")+' placeholder="输入日志标题"></label>'+field(monthly?"本月成果 / 技术总结":"今日进展 / 技术笔记","content",7,20000)+field("问题与阻碍","blockers",3,8000)+field(monthly?"下月计划":"下一步行动","next",3,8000)+journalTaskPicker(d,tagsByTask)+'<div class="form-actions"><button type="submit" class="primary" '+(S.busy?"disabled":"")+'>'+ (S.busy?"保存中…":"保存日志")+'</button>'+(exists?button("删除","delete","","danger-quiet"):"")+'</div>'+(S.deletePending?'<div class="confirm"><p>确定删除 '+esc(S.period)+' 的记录？此操作无法撤销。</p>'+button("确认删除","confirmdelete","","danger")+button("取消","canceldelete")+'</div>':"")+'</form>'+(d.updatedAt?'<p class="muted last-edit">最后更新：'+esc(new Date(d.updatedAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"}))+'</p>':"")+'</section><aside class="journal-side"><section class="archive"><div class="archive-head"><h2>历史记录</h2><span class="tag">'+S.logs.filter(l=>l.kind===S.view).length+' 篇</span></div><div class="search"><input id="query" aria-label="搜索日志或标签" placeholder="搜索标题、内容或标签" value="'+attr(S.q)+'"></div><label class="filter">按路线标签筛选<select id="tag-filter"><option value="">全部标签</option>'+routeTags.map(tag=>'<option value="'+attr(tag)+'" '+(S.tagFilter===tag?"selected":"")+'>#'+esc(tag)+'</option>').join("")+'</select></label><label class="filter">按路线任务筛选<select id="filter"><option value="all">全部任务</option>'+tasks.map(t=>'<option value="'+attr(t.id)+'" '+(S.filter===t.id?"selected":"")+'>'+esc(t.title)+'</option>').join("")+'</select></label><div id="archive-list" class="archive-list">'+archiveItems(tagsByTask)+'</div></section>'+(monthly?'<section class="archive month-log"><h2>本月每日记录</h2><p class="muted">月度总结的证据来源。</p>'+(daily.length?daily.sort((a,b)=>b.period.localeCompare(a.period)).map(l=>'<button type="button" class="archive-item" data-action="entry" data-value="daily:'+attr(l.period)+'"><span class="archive-date">'+esc(l.period)+'</span><strong>'+esc(l.title)+'</strong><p>'+esc(l.content||l.next||l.blockers)+'</p></button>').join(""):'<p class="muted">本月暂无每日记录。</p>')+'</section>':"")+'<section class="tip"><h3>记录原则</h3><p>记录可验证的成果，而不仅仅是耗费的时间。关联路线任务，并写下失败原因和后续行动。</p></section></aside></div>'}
function render(){if(!isSignedIn()){app.innerHTML=loginView();return;}if(!S.ready){app.innerHTML='<div class="login-shell"><section class="login-card">'+brand()+'<h1>个人工作区</h1><p role="status">'+(S.busy?"正在同步云端记录…":esc(S.error||"无法读取记录"))+'</p>'+(S.busy?"":button("重新读取","load","","primary")+button("退出会话","logout"))+'</section></div>';return;}
app.innerHTML='<div class="shell"><aside class="sidebar '+(S.mobile?"mobile-open":"")+'"><div class="brand"><div class="mark">V<span>.</span></div><div><strong>VIHO</strong><small>PERSONAL WORKSPACE</small></div>'+button("×","mobile","","mobile-close icon-btn")+'</div><div class="nav-label">WORKSPACE</div><nav>'+nav.map(n=>'<button type="button" class="nav '+(S.view===n[0]?"active":"")+'" data-action="nav" data-value="'+n[0]+'"><span class="nav-symbol" aria-hidden="true">'+n[3]+'</span><span>'+n[1]+'<small>'+n[2]+'</small></span>'+(S.view===n[0]?"<i></i>":"")+'</button>').join("")+'</nav><div class="side-bottom"><div class="side-note"><span class="dot"></span> 长期目标 <p class="profile-goal">'+esc(S.profile.goal)+'</p></div>'+button("导出全部记录","export")+button("退出会话","logout")+'<small>PRIVATE WORKSPACE · CST</small></div></aside>'+(S.mobile?'<div class="scrim" data-action="mobile"></div>':"")+'<div class="main"><header class="topbar"><div class="breadcrumb">'+button("☰","mobile","","mobile-menu icon-btn")+'<span>个人网站</span><span class="slash">/</span><strong>'+nav.find(n=>n[0]===S.view)[1]+'</strong></div><div class="top-right"><span class="date">'+dateLocal()+'</span><span class="avatar">VH</span></div></header><main class="content" id="main">'+(S.error?'<div class="alert" role="alert">'+esc(S.error)+button("重新读取","load")+'</div>':"")+(S.view==="overview"?overview():S.view==="roadmap"?roadmapView():S.view==="radar"?'<div id="radar-mount"></div>':S.view==="development"?'<div id="development-mount"></div>':journal())+'<footer>VIHO · PERSONAL DEVELOPMENT <span>Private workspace</span></footer></main></div>'+(S.notice?'<div class="toast" role="status">✓ '+esc(S.notice)+'</div>':"")+'</div>';
if(S.view==="radar") {
  radar??=createRadar();
  $("#radar-mount").append(radar);
}
if(S.view==="development") {
  development??=createDevelopment({request:developmentRequest,refresh:refreshDevelopment,dateLocal,openJournal:(kind,period)=>go(kind,period),openRoadmap:()=>go("roadmap")});
  $("#development-mount").append(development.root);
  development.root.inert=S.busy;
  development.update(developmentSnapshot());
}
}
function dirty(){S.dirty=true;const x=$("#draft-status");if(x){x.textContent="未保存";x.className="state current"}}
app.addEventListener("input",e=>{if(!labels[S.view])return;const el=e.target;if(el.id==="query"){S.q=el.value;$("#archive-list").innerHTML=archiveItems();}else if(el.name&&S.draft&&["title","content","blockers","next"].includes(el.name)){S.draft[el.name]=el.value;dirty()}});
app.addEventListener("change",e=>{const el=e.target;if(el.dataset.task){const id=el.dataset.task;mutate({action:"toggle",taskId:id,done:el.checked},d=>{S.tasks=S.tasks.filter(t=>t.taskId!==id);if(d.completion)S.tasks.push(d.completion)});}else if(el.dataset.link&&S.draft){const id=el.dataset.link;S.draft.taskIds=el.checked?[...new Set([...S.draft.taskIds,id])]:S.draft.taskIds.filter(x=>x!==id);dirty();$("#draft-route-tags").innerHTML=routeTagChips(linkedRouteTags(S.draft.taskIds,routeTagsByTask()));const parent=el.closest("details");if(parent){const n=parent.querySelectorAll("input:checked").length,parentTotal=parent.querySelectorAll("input").length;parent.querySelector("summary span").textContent=n+"/"+parentTotal;}}else if(el.id==="period"){if(!periodChange(el.value))el.value=S.period;}else if(el.id==="filter"){S.filter=el.value;$("#archive-list").innerHTML=archiveItems();}else if(el.id==="tag-filter"){S.tagFilter=el.value;$("#archive-list").innerHTML=archiveItems();}});
app.addEventListener("submit",e=>{if(S.view==="development")return;e.preventDefault();if(e.target.id!=="journal-form"||!S.draft)return;if(!S.draft.title.trim()||![S.draft.content,S.draft.blockers,S.draft.next].some(v=>v.trim())){S.error="请填写标题和至少一项日志内容。";render();return;}mutate({...S.draft,action:"save",kind:S.view,period:S.period},r=>{S.logs=S.logs.filter(l=>!(l.kind===S.view&&l.period===S.period));S.logs.push(r.entry);selectDraft();});});
app.addEventListener("click",e=>{const el=e.target.closest("[data-action]");if(!el)return;const a=el.dataset.action,v=el.dataset.value;switch(a){case"login":login();break;case"load":if(allowLeave())load();break;case"logout":void logout();break;case"nav":go(v);break;case"entry":{const [k,p]=v.split(":");go(k,p);break}case"period":periodChange(v);break;case"shift":shift(Number(v));break;case"today":periodChange(S.view==="monthly"?dateLocal().slice(0,7):dateLocal());break;case"mobile":S.mobile=!S.mobile;render();break;case"tasklogs":go("daily",undefined,{taskFilter:v});break;case"taglogs":go("daily",undefined,{tagFilter:v});break;case"delete":S.deletePending=true;render();break;case"canceldelete":S.deletePending=false;render();break;case"confirmdelete":mutate({action:"delete",kind:S.view,period:S.period},()=>{S.logs=S.logs.filter(l=>!(l.kind===S.view&&l.period===S.period));selectDraft();});break;case"export":{const url=URL.createObjectURL(new Blob([JSON.stringify({exportedAt:new Date().toISOString(),tasks:S.tasks,logs:S.logs,...(S.workspace?{workspace:S.workspace}:{})},null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="viho-career-"+dateLocal()+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);break}}});
window.addEventListener("beforeunload",e=>{if(S.dirty||development?.isDirty()){e.preventDefault();e.returnValue=""}});
window.addEventListener("hashchange",()=>{const view=location.hash.slice(1);if(S.ready&&view!==S.view&&nav.some(n=>n[0]===view)&&!go(view))history.replaceState(null,"","#"+S.view);});
async function start(){
  if(!googleHosted){
    acceptCallback();
    S.token=sessionStorage.getItem(storeKey)||"";
  }
  const initial=location.hash.slice(1);
  if(nav.some(n=>n[0]===initial)){
    S.view=initial;
    S.period=initial==="monthly"?dateLocal().slice(0,7):dateLocal();
  }
  if(googleHosted){
    try{
      const session=await fetch("/auth/session",{cache:"no-store"});
      if(session.status===503)S.error="Google 登录尚未启用。";
      else if(session.status===204)S.googleSession=true;
      else if(session.status!==401)S.error="无法检查登录状态，请稍后重试。";
    }catch{
      S.error="无法检查登录状态，请稍后重试。";
    }
  }
  if(isSignedIn())await load();
  else render();
}
void start();
