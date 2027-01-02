/* Independent North-page viewer. No transactions, no writes to the JC ledger. */
(()=>{
"use strict";
function isUpcoming(row,now=Date.now()){
 return ["selling","scheduled"].includes(row.status)&&Date.parse(row.cutoff)>now;
}
function reviewRow(row,orders){
 const entries=orders.filter(o=>o.legs.length===1&&o.legs[0].id===row.id).map(o=>{
  const leg=o.legs[0],market=row.markets?.[leg.market],s=o.settlement;
  // Only the locked record and official outcome determine a grade.
  const state=s?.status==="settled"?(s.hit?"hit":"miss"):s?.status==="void"?"void":"pending";
  return {strategy:o.strategy,market:leg.market,picks:leg.picks,winning:market?.winning||null,state};
 });
 return {entries,hits:entries.filter(e=>e.state==="hit").length,misses:entries.filter(e=>e.state==="miss").length};
}
// Read-only fixture previews. They never enter the official prediction,
 // settlement, or simulation objects.
function validPublicNorth(data,now=Date.now()){
 if(data?.schema!=="north-public-schedule-v1"||!isSnapshotRowList(data.rows)||!Array.isArray(data.sources)||
    !Number.isFinite(Date.parse(data.checked_at))||Date.parse(data.checked_at)>now)return null;
 if(!data.rows.length)return [];
 const hosts=new Set(data.sources.filter(x=>typeof x==="string"&&/^https:\/\/(?:m\.dongqiudi\.com|app-live-m\.500\.com|trade\.500\.com|live\.500\.com|www\.bjlot\.com\.cn)\//.test(x)).map(x=>new URL(x).hostname));
 if(hosts.size<1)return null;
 const keys=new Set(),out=[];
 for(const r of data.rows){
  const k=r.issue+"/"+r.no,at=Date.parse(r.kickoff);
  if(!/^\d{5}$/.test(r.issue)||!Number.isInteger(r.no)||r.no<1||r.no>999||!Number.isFinite(at)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(r.kickoff)||new Date(at+2*3600000).toISOString().slice(0,10)!==r.date||keys.has(k)||![r.home,r.away,r.league].every(x=>typeof x==="string"&&x.trim()&&x.length<=60))return null;
  if(r.score!=null&&!/^\d{1,2}:\d{1,2}$/.test(r.score))return null;
  if(r.line!=null&&!Number.isInteger(r.line)&&!(typeof r.line==="string"&&/^-?\d+$/.test(r.line)))return null;
  if(r.sp!=null&&(!Array.isArray(r.sp)||r.sp.length!==3||!r.sp.every(x=>Number.isFinite(Number(x))&&Number(x)>1)))return null;
  keys.add(k);
  const row={issue:r.issue,no:r.no,date:r.date,kickoff:r.kickoff,home:r.home,away:r.away,league:r.league,publicPreview:true};
  if(/^\d{1,2}:\d{1,2}$/.test(r.score||""))row.score=r.score;
  if(Number.isInteger(r.line)||/^-?\d+$/.test(String(r.line??"")))row.line=Number(r.line);
  if(Array.isArray(r.sp)&&r.sp.length===3&&r.sp.every(x=>Number(x)>1))row.sp=r.sp.map(Number);
  out.push(row);
 }
 return out.length?out:null;
}
function northPreviewRows(preview,official,now=Date.now()){
 const ids=new Set(official.map(r=>r.issue+"/"+r.no));
 return preview.filter(r=>!ids.has(r.issue+"/"+r.no));
}
// Public 90-minute scores are an auxiliary display/accuracy input only; they cannot
// mutate fixture.score, market winning SP, official confirmation or simulation settlement.
function validNorthPublicResults(data,fixtures,now=Date.now()){
 if(data?.schema!=="beidan-public-results-v1"||data.research_epoch!=="V150-2026-12-24"||data.epoch_started_at!=="2026-12-24T14:56:00+08:00"||!isSnapshotRowList(data.rows))return null;
 const rows=Object.values(fixtures),keys=new Map();
 for(const r of data.rows){
  if(!/^\d{5}$/.test(r.issue)||!Number.isInteger(r.no)||r.no<1||r.no>999||!/^\d{1,2}:\d{1,2}$/.test(r.score||"")||!Array.isArray(r.sources))return null;
  const at=Date.parse(r.observed_at),kick=Date.parse(r.kickoff);
  if(!Number.isFinite(at)||!Number.isFinite(kick)||at>now||at<kick+90*60*1000) return null;
  const sources=r.sources.filter(x=>{try{const u=new URL(x);return u.protocol==="https:"&&!u.username&&!u.password&&(!u.port||u.port==="443")}catch{return false}});
  const domains=new Set(sources.map(x=>{const host=new URL(x).hostname.toLowerCase();return ["dongqiudi.com","500.com","sporttery.cn","bjlot.com.cn","footballwebpages.co.uk","besoccer.com","flashscore.co.uk","fotscore.com"].find(d=>host===d||host.endsWith("."+d))}).filter(Boolean));
  if(sources.length!==r.sources.length||domains.size<2)return null;
  const f=rows.filter(f=>["issue","no","date","home","away","kickoff"].every(k=>f[k]===r[k]));
  if(f.length!==1||f[0].status==="void")return null;
  const key=f[0].id;
  if(keys.has(key))return null;
  keys.set(key,{id:key,score:r.score,sources,observed_at:r.observed_at,issue:r.issue,no:r.no,date:r.date,home:r.home,away:r.away,kickoff:r.kickoff});
 }
 return [...keys.values()];
}
function scoreOutcome(market,score,line){
 if(!/^\d{1,2}:\d{1,2}$/.test(score||""))return null;
 const [h,a]=score.split(":").map(Number);
 if(market==="handicap"&&line!==null&&line!==undefined&&Number.isInteger(Number(line))){const d=h-a+Number(line);return d>0?"3":d===0?"1":"0"}
 if(market==="goals")return h+a>=7?"7+":String(h+a);
 if(market==="score"){
  const keys=["1:0","2:0","2:1","3:0","3:1","3:2","4:0","4:1","4:2","0:0","1:1","2:2","3:3","0:1","0:2","1:2","0:3","1:3","2:3","0:4","1:4","2:4"];
  return keys.includes(score)?score:h>a?"胜其它":h===a?"平其它":"负其它";
 }
 return null;
}
if(typeof module!=="undefined"&&module.exports){module.exports={isUpcoming,reviewRow,validPublicNorth,validNorthArchive,northPreviewRows,matchPhase,validNorthPublicResults,scoreOutcome};return}
const $=id=>document.getElementById(id);
const root=$("beidanPage"),simRoot=$("simulationPage");if(!root||!simRoot)return;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const label={handicap:"让球胜平负",goals:"进球数",score:"比分",odd_even:"上下单双",half_full:"半全场"};
const stateText={selling:"在售",scheduled:"待开售",settled:"已开奖",pending:"待开奖",void:"作废"};
const dir={"3":"胜","1":"平","0":"负"};
const fmt=(market,value)=>market==="handicap"?(dir[value]||value):market==="goals"?value+"球":market==="half_full"?String(value).split("-").map(x=>dir[x]||x).join(""):value;
const money=n=>"¥"+Number(n||0).toFixed(2);
const signed=n=>Number(n)>0?"+"+money(n):Number(n)<0?"-"+money(-Number(n)):money(0);
const netClass=n=>Number(n)>0?"bd-positive":Number(n)<0?"bd-negative":"";
const empty=t=>`<div class="bd-empty">${esc(t)}</div>`;
let currentDate="",manualNorthDate=false,view="schedule",model="all",simMarket="jc",doc=null,northReadPromise=null,loadedAt=0,matchSearch="",bdSize=2,marketView="mixed";
const openMatches=new Set();
const marketOrder=["handicap","goals","score","half_full","odd_even"];
const marketKeys={handicap:["3","1","0"],goals:["0","1","2","3","4","5","6","7+"],score:["1:0","2:0","2:1","3:0","3:1","3:2","4:0","4:1","4:2","胜其它","0:0","1:1","2:2","3:3","平其它","0:1","0:2","1:2","0:3","1:3","2:3","0:4","1:4","2:4","负其它"],half_full:["3-3","3-1","3-0","1-3","1-1","1-0","0-3","0-1","0-0"],odd_even:["上单","上双","下单","下双"]};
const bdSlip=new Map();
function labelStrategy(s){return s.replace("handicap", "让球").replace("goals","进球数").replace("score","比分")}
function freshSP(row,market,now=Date.now()){
 const at=Date.parse(row.markets?.[market]?.observed_at);
 return at<=now&&now-at<1800000;
}
function isLive(row){return row.status==="selling"&&Date.parse(row.cutoff)>Date.now()&&Date.parse(row.kickoff)>Date.now()&&freshSP(row,"handicap")}
function rowsFor(day){return Object.values(doc.history.fixtures||{}).filter(r=>r.date===day).sort((a,b)=>a.cutoff.localeCompare(b.cutoff)||a.no-b.no)}
function validNorthCutoff(row,cutoff,at){
 const base=Date.parse("2026-12-24T14:56:00+08:00"),cut=Date.parse(cutoff),current=Date.parse(row?.cutoff);
 if(!row||![at,cut,current].every(Number.isFinite)||!(base<=at&&at<cut))return false;
 const official=row.official_identity;
 if(official){
  if(row.source_kind!=="public"||!["issue","no","date","home","away","line"].every(k=>row[k]!==undefined&&row[k]===official[k])||typeof official.id!=="string"||!official.id.startsWith(row.issue+"-")||official.id===row.id)return false;
  const verified=Date.parse(official.cutoff);
  if(!Number.isFinite(verified)||at>=verified)return false;
 }
 if(cutoff===row.cutoff)return true;
 const first=row.first_lock_cutoff;
 if(!official||!isResearchEpoch(first)||!["id","issue","date"].every(k=>first[k]===row[k])||first.pre_match_line!==row.line||first.cutoff!==cutoff)return false;
 const captured=Date.parse(first.captured_at);
 return Number.isFinite(captured)&&base<=captured&&captured<=at&&at<current;
}
function validNorthPrediction(row,p){
 if(!row)return null;
 const base=Date.parse("2026-12-24T14:56:00+08:00"),capture=Date.parse(p?.captured_at);
 if(!isResearchEpoch(p)||p.id!==row.id||p.issue!==row.issue||!validNorthCutoff(row,p.cutoff,capture))return null;
 const markets=Object.fromEntries(Object.entries(p.markets||{}).filter(([k,m])=>{
   const at=Date.parse(m?.sp_observed_at);
   return Number.isFinite(at)&&at>=base&&at<=capture;
 }));
 return Object.keys(markets).length?{...p,markets}:null;
}
function predFor(row){
 const revised=validNorthPrediction(row,doc.history.prediction_revisions?.[row.id]);
 if(revised?.rescored_after_lineup||revised?.rescored_after_model)return revised;
 return validNorthPrediction(row,doc.history.predictions?.[row.id]);
}
function validNorthOrder(h,o){
 const base=Date.parse("2026-12-24T14:56:00+08:00"),created=Date.parse(o?.created_at);
 const revision=o?.kind==="dc20_market80";
 return o?.research_epoch==="V150-2026-12-24"&&Number.isFinite(created)&&created>=base&&Array.isArray(o.legs)&&o.legs.length>0&&
  new Set(o.legs.map(l=>l.id)).size===o.legs.length&&o.legs.every(l=>{
    const f=h.fixtures?.[l.id],lock=Date.parse(l.locked_at),at=Date.parse(l.sp_observed_at),cut=Date.parse(l.cutoff);
    return f&&l.issue===f.issue&&validNorthCutoff(f,l.cutoff,lock)&&[lock,at,cut].every(Number.isFinite)&&at>=base&&at<=lock&&(revision||lock-at<30*60*1000);
  });
}
function quoteSp(row,market,key){
 const current=predFor(row)?.markets?.[market];
 const saved=validNorthPrediction(row,doc.history.predictions?.[row.id])?.markets?.[market];
 const live=row.markets?.[market];
 if(isUpcoming(row))return freshSP(row,market)&&Number(live?.ref_sp?.[key])>1?Number(live.ref_sp[key]):null;
 const n=Number(live?.ref_sp?.[key]??current?.preclose_sp?.[key]??current?.ref_sp?.[key]??saved?.preclose_sp?.[key]??saved?.ref_sp?.[key]);
 return Number.isFinite(n)&&n>1?n:null;
}
function oddCell(row,market,key,live){
 const sp=quoteSp(row,market,key);
 const selected=bdSlip.get(row.id);
 const on=!!(selected&&selected.market===market&&selected.picks.some(p=>p.key===key));
 const text=`<span>${esc(fmt(market,key))}</span><b>${sp.toFixed(2)}</b>`;
 if(!live)return `<span class="bd-odd">${text}</span>`;
 return `<button type="button" class="bd-odd" data-bd-bet="${esc(row.id)}" data-bd-market="${market}" data-bd-key="${esc(key)}" aria-pressed="${on}">${text}</button>`;
}
function scoreSide(key){
 if(key==="胜其它")return "胜";
 if(key==="平其它")return "平";
 if(key==="负其它")return "负";
 const [home,away]=String(key).split(":").map(Number);
 return home>away?"胜":home<away?"负":"平";
}
function marketBlock(row,market,live){
 if(isUpcoming(row)&&row.markets?.[market]&&!freshSP(row,market))return "<p>参考 SP 已过期</p>";
 const keys=(marketKeys[market]||[]).filter(key=>quoteSp(row,market,key));
 if(!keys.length)return "";
 const title=market==="handicap"?`[${row.line>0?"+":""}${row.line}]`:label[market];
 if(market==="score"){
  const groups=["胜","平","负"].map(side=>{
   const list=keys.filter(key=>scoreSide(key)===side);
   return list.length?`<div class="bd-score-group"><span class="bd-score-side">${side}</span><div class="bd-odds-grid bd-odds-score">${list.map(key=>oddCell(row,market,key,live)).join("")}</div></div>`:"";
  }).join("");
  return `<div class="bd-market"><div class="bd-market-name">${esc(title)}</div>${groups}</div>`;
 }
 const buttons=keys.map(key=>oddCell(row,market,key,live)).join("");
 return `<div class="bd-market"><div class="bd-market-name">${esc(title)}</div><div class="bd-odds-grid bd-odds-${market}">${buttons}</div></div>`;
}
function matchPhase(row,now){
 if(row.status==="void"||row.status==="settled")return "finished";
 const kickoff=Date.parse(row.kickoff);
 if(Number.isFinite(kickoff)){
  if(now>=kickoff+2*60*60*1000)return "finished";
  if(now>=kickoff)return "playing";
  return "upcoming";
 }
 return ["settled","pending"].includes(row.status)?"finished":"upcoming";
}
function summarySp(row,highlight=null,phase="upcoming"){
 const values=marketKeys.handicap.map((key,i)=>{
  const saved=phase==="finished"&&!row.publicPreview&&typeof predFor==="function"?predFor(row)?.markets?.handicap:null;
  const value=row.publicPreview?Number(row.sp?.[i]):Number(row.markets?.handicap?.ref_sp?.[key]??saved?.preclose_sp?.[key]??saved?.ref_sp?.[key]);
  return Number.isFinite(value)&&value>1?value:null;
 });
 const hasLine=row.line!=null&&String(row.line).trim()!==""&&Number.isInteger(Number(row.line));
 const line=hasLine?Number(row.line):null;
 if(!values.some(v=>v!==null))return "";
 // 北单只有一组让球胜平负SP。0球等同普通胜平负，非0球不能冒充普通赔率。
 const kind=line===0?"normal":line===null?"unknown":"handicap";
 const title=line===0?"普通":line===null?"让球数缺失":"让球 "+(line>0?"+":"")+line;
 const names=kind!=="normal"?["让胜","让平","让负"]:["胜","平","负"];
 const quotes=values.some(v=>v!==null)?values.map((v,i)=>'<span class="bd-sp-value'+(highlight===marketKeys.handicap[i]?' bd-picked-option':'')+'">'+esc(names[i])+' <b>'+(v===null?"—":v.toFixed(2))+'</b></span>').join('<span class="bd-sp-break" aria-hidden="true">/</span>'):"";
 return '<span class="bd-match-sp bd-sp-'+kind+'" title="北单赛前参考SP；非零让球不等同普通胜平负，结算以开奖SP为准"><span class="bd-match-line">'+esc(phase==="finished"?"赛前SP · "+title:title)+'</span>'+quotes+'</span>';
}
function v5PreviewOn(){
 return !!(doc?.board&&Object.prototype.hasOwnProperty.call(doc.board,"v5_research"))
  ||!!(doc?.history&&Object.prototype.hasOwnProperty.call(doc.history,"v5_research"));
}
function v5Row(row){
 return doc?.board?.v5_research?.[row.id]||doc?.history?.v5_research?.[row.id]||null;
}
function v5TopKey(map){
 const rows=Object.entries(map||{}).filter(([,v])=>Number.isFinite(v));
 return rows.length?rows.sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0])))[0][0]:null;
}
function v5TopPair(map){
 return Object.entries(map||{}).filter(([,v])=>Number.isFinite(v)).sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0]))).slice(0,2).map(([k])=>k);
}
function v5SummaryAnalysis(row,phase){
 if(row.publicPreview)return "";
 const g=v5Row(row);
 if(!g||g.status!=="V5-research"){
  const why=(g?.reasons||[]).join("、")||"无V5资料";
  return '<span class="bd-match-info bd-v5-grey" title="赛前资料不足，不新增模拟">资料不足 · 暂无推测</span>';
 }
 const tab=marketView||"mixed";
 const line=g.handicap?.line;
 const hKey={win:"3",draw:"1",loss:"0"}[Object.entries({win:g.handicap?.win,draw:g.handicap?.draw,loss:g.handicap?.loss}).sort((a,b)=>b[1]-a[1])[0]?.[0]];
 const direction={"3":"胜","1":"平","0":"负"},handicapDir={"3":"让胜","1":"让平","0":"让负"};
 const field=(name,value)=>value?'<span>'+esc(name)+' <b>'+esc(value)+'</b></span>':"";
 const hLabel=Number(line)>0?"+"+line:String(line??"");
 const one=[],two=[];
 if(tab==="mixed"||tab==="handicap"){
  if(Number(line)===0)one.push(field("单向",direction[hKey]));
  else if(line!=null)one.push(field("让球",hKey?hLabel+" "+handicapDir[hKey]:""));
 }
 if(tab==="mixed"||tab==="score")two.push(field("比分",v5TopKey(g.official_scores)));
 if(tab==="mixed"||tab==="goals"){
  const goals=v5TopPair(g.total_goals);
  two.push(field("进球",goals.map(k=>k==="7+"?"7+":k).join("/")+(goals.length?"球":"")));
 }
 if(tab!=="mixed"&&tab!=="handicap"&&tab!=="goals"&&tab!=="score")
  return '<span class="bd-match-info bd-v5-grey">北单V5研究 · 本标签页无对应研究输出</span>';
 const a=one.filter(Boolean).join('<i aria-hidden="true"> · </i>'),b=two.filter(Boolean).join('<i aria-hidden="true"> · </i>');
 const stamp=phase==="upcoming"?"V5研究":"赛前V5研究";
 return '<span class="bd-match-info" title="北单V5研究参考，正式资金禁用；评级单列，不上榜不投入">'+
  (a?'<span class="bd-analysis-line"><small>'+stamp+'</small> '+a+'</span>':"")+(b?'<span class="bd-analysis-line">'+(!a?'<small>'+stamp+'</small> ':"")+b+'</span>':"")+'</span>';
}
function summaryAnalysis(row,phase,marks={}){
 if(row.publicPreview)return "";
 if(v5PreviewOn())return v5SummaryAnalysis(row,phase);
 const p=typeof predFor==="function"?predFor(row):null,markets=p?.markets||{};
 const hasLine=row.line!=null&&String(row.line).trim()!==""&&Number.isInteger(Number(row.line));
 const line=hasLine?Number(row.line):null;
 const sameLine=hasLine&&p?.pre_match_line!=null&&Number(p.pre_match_line)===line;
 const valid=(market,key)=>typeof key==="string"&&(marketKeys[market]||[]).includes(key);
 const first=(market)=>valid(market,markets[market]?.ranked?.[0])?markets[market].ranked[0]:null;
 const pair=(market)=>{const a=markets[market]?.pair;return Array.isArray(a)&&a.length===2&&new Set(a).size===2&&a.every(k=>valid(market,k))?a:[]};
 const direction={"3":"胜","1":"平","0":"负"},handicapDir={"3":"让胜","1":"让平","0":"让负"};
 const h=valid("handicap",marks.handicap)?marks.handicap:sameLine?first("handicap"):null;
 const hp=sameLine?pair("handicap"):[];
 const field=(name,value,highlight=false)=>value?'<span>'+esc(name)+' <b'+(highlight?' class="bd-analysis-mark"':'')+'>'+esc(value)+'</b></span>':"";
 const hLabel=line>0?"+"+line:String(line);
 const one=[];
 if(line===0){one.push(field("单向",direction[h],!!marks.handicap),field("双向",hp.map(k=>direction[k]).join("/")));}
 else if(line!==null){one.push(field("让球",h?hLabel+" "+handicapDir[h]:"",!!marks.handicap),field("让球双向",hp.map(k=>handicapDir[k]).join("/")));}
 const sc=valid("score",marks.score)?marks.score:first("score");
 const g=valid("goals",marks.goals)?[marks.goals]:(pair("goals").length?pair("goals"):[first("goals")].filter(Boolean));
 const two=[field("比分",sc,!!marks.score),field("进球",g.map(k=>k==="7+"?"7+":k).join("/")+(g.length?"球":""),!!marks.goals)];
 const a=one.filter(Boolean).join('<i aria-hidden="true"> · </i>'),b=two.filter(Boolean).join('<i aria-hidden="true"> · </i>');
 if(!a&&!b)return phase==="finished"?'<span class="bd-match-info">无有效赛前锁定记录</span>':"";
 return '<span class="bd-match-info" title="已保存的赛前研究参考，未通过长期收益验证；无记录的项目不显示">'+
  (a?'<span class="bd-analysis-line"><small>'+(phase==="finished"?"赛前锁定":"参考")+'</small> '+a+'</span>':"")+(b?'<span class="bd-analysis-line">'+(!a?'<small>'+(phase==="finished"?"赛前锁定":"参考")+'</small> ':"")+b+'</span>':"")+'</span>';
}
function originalBoardRank(row,phase){
 if(phase!=="upcoming"||row.publicPreview)return null;
 const o=doc?.board?.formal_rank?.[row.id];
 if(!o||!["A","B"].includes(o.grade)||!["3","1","0"].includes(o.option)||Date.parse(o.valid_until)<=Date.now())return null;
 if(o.play==="RQSPF"&&Number(o.line)!==Number(row.line))return null;
 const dir=o.play==="RQSPF"?{"3":"让胜","1":"让平","0":"让负"}:{"3":"胜","1":"平","0":"负"};
 return {...o,direction:dir[o.option]};
}
function previousBoardRank(row,phase){
 if(phase!=="upcoming"||row.publicPreview||row.status!=="selling"||!(Date.parse(row.cutoff)>Date.now()))return null;
 const o=doc?.board?.last_valid_rank?.[row.issue+":"+row.no];
 if(!o||o.status!=="stale_display_only"||o.new_simulation!==false||!["A","B"].includes(o.grade)||!["3","1","0"].includes(o.option)||!(Date.parse(o.valid_until)<=Date.now()))return null;
 if(o.play==="RQSPF"&&Number(o.line)!==Number(row.line))return null;
 if(o.play==="1X2"&&Number(row.line)!==0)return null;
 const dir=o.play==="RQSPF"?{"3":"让胜","1":"让平","0":"让负"}:{"3":"胜","1":"平","0":"负"};
 return {...o,direction:dir[o.option]};
}
function fixture(row,phase,highlight=null){
 const kickoff=String(row.kickoff||"").slice(11,16);
 const cutoff=String(row.cutoff||"").slice(11,16);
 const canPick=phase==="upcoming"&&!row.publicPreview&&isLive(row);
 const markets=marketView==="mixed"?marketOrder:[marketView];
 const blocks=!row.publicPreview?markets.map(market=>marketBlock(row,market,canPick)).join(""):"";
 const picked=canPick?bdSlip.get(row.id):null;
 const selection=picked?label[picked.market]+" · "+picked.picks.map(p=>p.label).join("/"):"";
 const v5on=v5PreviewOn();
 const marks=!v5on&&phase==='upcoming'&&!row.publicPreview?(typeof highlight==='string'?{handicap:highlight}:highlight||{}):{};
 const originalRank=originalBoardRank(row,phase);
 const previousRank=originalRank?null:previousBoardRank(row,phase);
 const marked=Boolean(originalRank)||(!v5on&&Object.values(marks).some(Boolean));
 const rowOdds=summarySp(row,originalRank?.option??marks.handicap??null,phase);
 const info=summaryAnalysis(row,phase,marks);
 const score=row.status==="void"?"作废":phase==="finished"?fixtureScore(row):"";
 const scoreState=phase==="finished"?fixtureScoreState(row):"";
 const header=`<span class="bd-match-side"><span class="bd-match-number" aria-label="北单 ${String(row.no).padStart(3,"0")}">${String(row.no).padStart(3,"0")}</span><span class="bd-match-meta"><b>${esc(row.league)}</b><span>${esc(kickoff||"—")}</span>${phase==="playing"?'<span class="bd-playing-label">进行中</span>':canPick?'<span class="bd-sale-status">在售</span>':""}</span></span>
 <span class="bd-match-teams"><strong>${esc(row.home)}</strong><em>${esc(score|| (phase==="finished"?"待核对":"VS"))}</em><strong>${esc(row.away)}</strong>${scoreState?'<small class="bd-inline-score-state" title="'+esc(publicScoreFor(row)?"公开比分已交叉核对，官方SP待补":scoreState)+'">'+esc(scoreState)+'</small>':""}</span>
 ${info}${rowOdds}${selection?`<span class="bd-match-selection">${esc(selection)}</span>`:""}`;
 const context=v5on?null:doc?.board?.display_probabilities?.[row.id];
 const v5=v5on?v5Row(row):null;
 if(!blocks&&!context&&!v5&&!v5on)return `<div class="bd-fixture bd-match-row bd-match-${phase}"><div class="bd-match-summary">${header}</div></div>`;
 return `<details class="bd-fixture bd-match-row bd-match-${phase}${marked?" bd-recommended":""}" data-match="${esc(row.id)}"${openMatches.has(row.id)?" open":""}>
 <summary class="bd-match-summary">${header}${originalRank?'<span class="rank-card bd-match-qualifier" title="原榜V2，非V5正式排名"><span class="rank-card-kicker">'+esc(originalRank.grade)+' 上榜</span><span class="rank-card-note">原榜</span><b>'+esc(originalRank.direction)+'</b></span>':previousRank?'<span class="rank-card bd-match-qualifier" title="上次真实原榜，报价待刷新，不属于当前正式资格"><span class="rank-card-kicker">'+esc(previousRank.grade)+' 上次上榜</span><span class="rank-card-note">待刷新</span><b>'+esc(previousRank.direction)+'</b></span>':marked?'<span class="rank-card bd-match-qualifier" title="研究观察候选，未验证长期收益"><span class="rank-card-kicker">推荐</span><span class="rank-card-note">观察</span></span>':'<span class="bd-match-arrow" aria-hidden="true">›</span>'}</summary>
 <div class="bd-expanded-market"><p class="bd-time">开赛 ${esc(kickoff||"—")} · SP 为参考值</p>${!v5on&&phase==="upcoming"&&doc?.board?.prediction_details?.[row.id]?"<p>"+esc(doc.board.prediction_details[row.id])+"</p>":""}${context?northDisplayProbabilities(context):''}${v5on&&typeof northV5Research==="function"?northV5Research(v5||{status:"grey",reasons:["无V5资料"]},marketView):''}${blocks||''}</div>
 </details>`;
}
function publicScoreFor(row){
 return (doc?.publicResults||[]).find(r=>r.id===row.id&&["issue","no","date","home","away","kickoff"].every(k=>r[k]===row[k]));
}
function fixtureScore(row){
 if((row.status==="settled")&&/^\d{1,2}:\d{1,2}$/.test(row.score||""))return row.score;
 return row.status==="void"?"":(publicScoreFor(row)?.score||"");
}
function fixtureScoreState(row){
 if(row.status==="void")return "官方作废";
 if(row.status==="settled")return "已开奖";
 if(publicScoreFor(row))return "待补SP";
 return "比分待核对";
}
function measureScroll(el){
 if(!el.classList.contains("bd-scroll-list")||!el.children[7])return;
 const box=el.getBoundingClientRect(),edge=el.children[7].getBoundingClientRect();
 const cap=Math.ceil(edge.bottom-box.top+el.scrollTop);
 if(box.width>0&&cap>0)el.style.setProperty("--bd-row-cap",cap+"px");
}
function refreshScrollCaps(){for(const id of ["bdMatches","bdResults","bdDailyReview"]){const el=$(id);if(el)measureScroll(el)}}
function scrollList(el,count){
 el.classList.toggle("bd-scroll-list",count>10);
 el.style.removeProperty("--bd-row-cap");
 if(count>10)requestAnimationFrame(()=>measureScroll(el));
 if(count>10){el.setAttribute("tabindex","0");el.setAttribute("aria-label","场次较多，可上下滑动")}
 else{el.removeAttribute("tabindex");el.removeAttribute("aria-label")}
}
function resultRows(rows){
 // Once the official selling deadline has passed, a pending match is retained in
 // the result area but never labelled as a completed, graded result without evidence.
 return rows.filter(r=>!isUpcoming(r));
}
function reviewMatch(row,orders){
 const review=reviewRow(row,orders);
 const actual=["handicap","goals","score"].map(k=>{
 const w=row.markets?.[k]?.winning;
 return w?`${esc(label[k])} ${esc(fmt(k,w))}`:"";
 }).filter(Boolean).join(" · ");
 const cards=review.entries.map(e=>{
   const status={hit:"✓ 中",miss:"× 未中",void:"作废",pending:"待开奖"}[e.state];
   return `<span class="bd-review-pick bd-${e.state}"><b>${esc(labelStrategy(e.strategy))}</b><small>${esc(e.picks.map(p=>fmt(e.market,p)).join(" / "))} · ${esc(status)}</small></span>`;
 }).join("");
 return `<div class="bd-review-match"><div class="bd-review-head"><small>${esc(row.issue)}-${String(row.no).padStart(3,"0")}</small><b>${esc(row.home)} VS ${esc(row.away)}</b><strong>${esc(fixtureScore(row)||(row.status==="void"?"作废":"比分待核对"))}</strong></div><div class="bd-muted">${esc(fixtureScoreState(row))}${actual?" · "+actual:" · 暂无完整开奖彩果"}</div>${cards?`<div class="bd-review-picks">${cards}</div>`:'<div class="bd-muted">无赛前预测 · 不计命中或未中</div>'}</div>`;
}
function northSettlement(row,trace){
 if(!Array.isArray(trace))return '';
 const matches=trace.filter(t=>t.policy==='FIRST'&&t.period===String(row.issue)&&Number(t.number)===Number(row.no)&&
   t.home===row.home&&t.away===row.away&&epochTime(t.kickoff)===epochTime(row.kickoff));
 if(matches.length!==1)return '';
 const t=matches[0];
 const state=t.reason==='missing_opening_sp'?'命中，待开奖 SP':t.state==='won'?'中奖':t.state==='lost'?'未中':t.state==='refunded'?'已退款':'待结算';
 const amount=t.state==='refunded'?t.refund_cents:t.net_gross_cents;
 const credit=Number.isSafeInteger(amount)&&amount>0?` · 已入账 ${(amount/100).toFixed(2)} 元`:'';
 return `<span>模拟 FIRST · ${state}${credit}</span>`;
}
function results(rows){
 if(!$("bdResults")||!$("bdResultCount")||!$("bdDailyReview")||!$("bdDailyLabel"))return;
 const list=resultRows(rows);
 const done=list.filter(r=>r.status==="settled"||r.status==="void");
 const publicCount=list.filter(r=>r.status!=="settled"&&r.status!=="void"&&publicScoreFor(r)).length;
 const awaiting=list.filter(r=>r.status!=="settled"&&r.status!=="void"&&!publicScoreFor(r)).length;
 $("bdResultCount").textContent=done.length+" 官方开奖"+(publicCount?" · "+publicCount+" 公开比分":"")+(awaiting?" · "+awaiting+" 无比分":"");
 $("bdResults").innerHTML=list.length?list.map(r=>{
 const sp=Object.keys(label).map(k=>{const m=r.markets?.[k];return m?.status==="settled"?`<span>${esc(label[k])} · ${esc(fmt(k,m.winning))} · SP ${esc(m.display_draw_sp||Number(m.draw_sp).toFixed(2))}</span>`:""}).join("");
 return `<details class="bd-result-detail"><summary class="bd-result"><small>${esc(r.issue)}-${String(r.no).padStart(3,"0")}</small><strong>${esc(r.home)}</strong><b>${r.status==="void"?"作废":esc(fixtureScore(r)||"比分待核对")}</b><strong>${esc(r.away)}</strong></summary><div class="bd-odds bd-result-sp">${sp||esc(fixtureScoreState(r)+" · 等待官方开奖SP")}${northSettlement(r,doc.history.settlement_trace)}</div></details>`
 }).join(""):empty("当天暂无赛果或待开奖场次");
 scrollList($("bdResults"),list.length);
 const records=doc.ledger.records.filter(o=>o.date===currentDate);
 const ids=new Set(list.map(r=>r.id));
 const matchOrders=records.filter(o=>o.legs.length===1&&ids.has(o.legs[0].id));
 const finished=matchOrders.filter(o=>o.settlement?.status==="settled");const hits=finished.filter(o=>o.settlement.hit).length;
 const obsReview=window.ObservationReview?.ready?ObservationReview.day("BD", currentDate):null;
 const combos=records.filter(o=>o.legs.length>1);
 if(finished.length){
  $("bdDailyLabel").textContent=`中 ${hits} · 未中 ${finished.length-hits}`;
  $("bdDailyReview").innerHTML=list.length?list.map(r=>reviewMatch(r,matchOrders)).join("")+(combos.length?`<h4>组合复盘</h4>${combos.map(orderLine).join("")}`:""):empty("暂无当日复盘。");
  scrollList($("bdDailyReview"),list.length+combos.length);
 }else if(obsReview){
  $("bdDailyLabel").textContent=ObservationReview.summaryLabel(obsReview);
  $("bdDailyReview").innerHTML=ObservationReview.auditHtml(obsReview);
 }else{
  $("bdDailyLabel").textContent="暂无预测复盘";
  $("bdDailyReview").innerHTML=list.length?list.map(r=>reviewMatch(r,matchOrders)).join("")+(combos.length?`<h4>组合复盘</h4>${combos.map(orderLine).join("")}`:""):empty("暂无当日复盘。");
  scrollList($("bdDailyReview"),list.length+combos.length);
 }
}
function orderLine(o){
 const names=o.legs.map(l=>{const r=doc.history.fixtures[l.id];return r?`${r.home} vs ${r.away}`:l.id}).join(" / ");
 const s=o.settlement;return `<div class="bd-paper-row"><div><b>${esc(labelStrategy(o.strategy))}</b><small>${esc(names)}</small></div><div><b class="${s&&netClass(s.net)}">${!s?"待开奖":s.status==="void"?"作废":s.hit?"✓ 中":"× 未中"}</b><small>${s&&s.status==="settled"?signed(s.net):""}</small></div></div>`
}
function combos(){
 if(!$("bdCombos"))return;
 const records=doc.ledger.records.filter(o=>o.date===currentDate&&o.legs.length>1);
 $("bdCombos").innerHTML=records.length?records.map(o=>`<div class="bd-paper-row"><div><b>${esc(labelStrategy(o.strategy))}</b><small>${o.legs.map(l=>{const r=doc.history.fixtures[l.id];return `${esc(r?.home||"")} vs ${esc(r?.away||"")} · ${esc(l.picks.map(x=>fmt(l.market,x)).join("/"))}`}).join("<br>")}</small></div><div class="bd-muted">模拟组</div></div>`).join(""):empty("暂无赛前锁定组合；等新场次开放后自动统计。");
}
const strategies=["方向单向","方向双向","进球数首选","进球数双选","比分首选","比分前三","上下单双","半全场","handicap 2串1","handicap 3串1","goals 2串1","goals 3串1","score 2串1","score 3串1"];
function stats(){
 if(!$("bdStats")||!$("bdStatPeriod")||!$("bdExtraStats"))return;
 const h=doc.history;const b=doc.board;
 const unique=[...new Map(Object.values(h.fixtures||{}).map(r=>[r.issue+"/"+r.no,r])).values()];
 const official=unique.filter(r=>r.status==="settled").length;
 const checked=unique.filter(r=>r.status!=="settled"&&r.status!=="void"&&publicScoreFor(r)).length;
 const upcoming=unique.filter(r=>matchPhase(r,Date.now())==="upcoming").length;
 $("bdStatPeriod").textContent=`预测观察从 ${h.start} 开始 · 已核对完赛 ${official+checked} 场（官方开奖 ${official} · 公开比分待开奖 ${checked}） · 待比赛 ${upcoming} 场 · 作废 ${b.all_void||0} 场 · 下方正式复盘按策略记录统计（同场可能重复）`;
 const sum=doc.ledger.summary;
 const grouped=s=>sum.filter(x=>x.strategy===s);
 const statCard=s=>{
 const a=grouped(s),count=a.reduce((t,x)=>t+x.count,0),hits=a.reduce((t,x)=>t+x.hits,0);
 return `<div>${esc(labelStrategy(s))}<b>${count?((100*hits/count).toFixed(1)+"%"):"—"}</b><span>${hits}/${count}　${count?"已结算":"暂无样本"}</span></div>`
 };
 $("bdStats").innerHTML='<div class="bd-statgrid">'+strategies.slice(0,6).map(statCard).join("")+'</div>';
 $("bdExtraStats").innerHTML=strategies.slice(6).map(statCard).join("");
 const provisional=$("bdPublicAccuracy");
 if(provisional){
  const acc={handicap:[0,0],goals:[0,0],score:[0,0]};
  for(const r of Object.values(h.fixtures||{})){
   if(r.status==="settled"||r.status==="void")continue;
   const pub=publicScoreFor(r),p=validNorthPrediction(r,h.predictions?.[r.id]);
   if(!pub||!p)continue;
   for(const k of Object.keys(acc)){
    if(k==="handicap"&&(p.pre_match_line==null||Number(p.pre_match_line)!==Number(r.line)))continue;
    const actual=scoreOutcome(k,pub.score,k==="handicap"?r.line:null),pick=p.markets?.[k]?.ranked?.[0];
    if(!actual||!marketKeys[k].includes(pick))continue;
    acc[k][1]++;if(actual===pick)acc[k][0]++;
   }
  }
  const cards=Object.entries(acc).filter(([,v])=>v[1]).map(([k,[hit,count]])=>'<div>'+esc(label[k])+'<b>'+hit+'/'+count+'</b><span>公开比分核对</span></div>').join("");
  provisional.innerHTML=cards?'<p class="bd-muted">待开奖观察 · 首次赛前锁定首选 · 每场每玩法一次<br>不计入正式命中率、模拟结算或收益</p><div class="bd-statgrid">'+cards+'</div>':"";
 }
}
function compare(){
 const c=doc.comparison;
 if(!c?.rows){$("bdComparePeriod").textContent="同期对照数据待同步";$("bdCompare").innerHTML=empty("两套模拟账本保持独立。");return}
 $("bdComparePeriod").textContent=`共同观察起点 ${c.start||"—"} · 每场 ¥100`;
 const side=(name,r)=>`<div><small>${esc(name)} · ${r.count} 场</small><b class="${netClass(r.net)}">${r.roi==null?"暂无ROI":r.roi.toFixed(2)+"%"}</b><small>${r.count?"净盈亏 "+signed(r.net):"暂无样本"}</small></div>`;
 $("bdCompare").innerHTML=c.rows.map(r=>`<div class="bd-compare-row"><b>${esc(r.name)}</b><div class="bd-statgrid">${side("竞彩",r.jc)}${side("北单模型",r.beidan)}</div><p class="bd-muted">${r.enough?"进入后续样本验证":"样本不足，不判断盈利稳定性"}${r.beidan_baseline.count?" · 北单市场基线另有 "+r.beidan_baseline.count+" 场":""}</p></div>`).join("");
}
function paper(){
 const base=doc.ledger.summary.filter(s=>model==="all"||s.kind===model);
 const items=strategies.map(s=>({s,rows:base.filter(x=>x.strategy===s)}));
 // Separate each strategy; no aggregate balance across overlapping assessments.
 $("bdPaperTotals").innerHTML=`<div class="bd-summary"><div>每场模拟本金<b>¥100</b></div><div>累计赛前预测<b>${Object.keys(doc.history.predictions||{}).length} 场</b></div></div>`;
 $("bdPaperRows").innerHTML=items.map(({s,rows})=>{
  if(!rows.length)return `<div class="bd-paper-row"><div><b>${esc(labelStrategy(s))}</b><small>0/100 · 等待赛前样本</small></div><div><b>—</b><small>暂无投入</small></div></div>`;
  return rows.map(r=>`<div class="bd-paper-row"><div><b>${esc(labelStrategy(s))}</b><small>${r.kind==="market_baseline"?"市场基线":"模型＋SP"} · ${r.count}/100 · 命中 ${r.hits}/${r.count} · 待开奖 ${r.pending}</small><small>投入 ${money(r.cost)} · 返还 ${money(r.return)}</small></div><div><b class="${netClass(r.net)}">${signed(r.net)}</b><small>ROI ${r.roi==null?"—":r.roi.toFixed(2)+"%"}</small></div></div>`).join("");
 }).join("");
 compare();
 const rec=doc.ledger.records.filter(o=>model==="all"||o.kind===model);
 $("bdPaperDetails").innerHTML=rec.length?rec.slice(-100).reverse().map(orderLine).join(""):empty("当前没有赛前模拟投入。");
}
function searchedRows(selected){
 const q=matchSearch.trim().toLowerCase();
 return q?selected.filter(r=>[r.home,r.away,r.league,r.no,String(r.no).padStart(3,"0"),r.issue].some(v=>String(v).toLowerCase().includes(q))):selected;
}
function previewFor(day){return northPreviewRows(doc.publicRows||[],Object.values(doc.history.fixtures||{})).filter(r=>r.date===day)}
let renderedDay="",renderedPhases="",lastSearch="",pendingInitialScroll=false,renderedAllFinished=false;
function showUpcomingFirst(){
 const list=$("bdMatches");
 if(!list.clientHeight){pendingInitialScroll=true;return}
 const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 list.scrollTop=renderedAllFinished||currentDate<today?0:(list.querySelector(".bd-current-matches")?.offsetTop??0);
 pendingInitialScroll=false;
}
function renderMatches(selected,onlyStatusChanges=false){
 const list=$("bdMatches");
 const known=new Set();
 const rows=searchedRows(selected.concat(previewFor(currentDate))).filter(row=>{
  const key=row.issue+"/"+row.no;
  if(known.has(key))return false;
  known.add(key);
  return true;
 });
 rows.sort((a,b)=>{
  const ta=Date.parse(a.kickoff),tb=Date.parse(b.kickoff);
  return (Number.isFinite(ta)?ta:0)-(Number.isFinite(tb)?tb:0)||a.no-b.no;
 });
 const now=Date.now();
 const paper=typeof window!=="undefined"?window.NorthPaperCombo:null;
 const observation=paper?.view(doc.board,currentDate,now);
 const entries=rows.map(row=>({row,phase:matchPhase(row,now),highlight:paper?Object.fromEntries(['handicap','goals','score'].map(k=>[k,paper.highlightFor(doc.board,row,currentDate,now,observation,k)]).filter(([,v])=>v)):null}));
 const finished=entries.filter(entry=>entry.phase==="finished");
 const current=entries.filter(entry=>entry.phase!=="finished");
 renderedAllFinished=!!entries.length&&!current.length;
 const signature=entries.map(({row,phase,highlight})=>row.issue+"/"+row.no+"/"+phase+"/"+JSON.stringify(highlight??{})).join(",");
 if(onlyStatusChanges&&signature===renderedPhases)return;
 const previous=list.querySelector(".bd-current-matches");
 const oldTop=list.scrollTop;
 const oldStart=previous?.offsetTop;
 const reset=renderedDay!==currentDate||lastSearch!==matchSearch;
 renderedDay=currentDate;
 lastSearch=matchSearch;
 renderedPhases=signature;
 const matchRows=entries=>entries.map(({row,phase,highlight})=>fixture(row,phase,highlight)).join("");
 const previousRows=finished.length?`<section class="bd-match-group" aria-label="已结束"><h3>已结束</h3>${matchRows(finished)}</section>`:"";
 const currentRows=current.length?matchRows(current):rows.length?"":empty(matchSearch?"没有匹配的场次。":"当天暂无场次。");
 $("bdListCount").textContent=rows.length+" 场";
 list.innerHTML=previousRows+(currentRows?`<div class="bd-current-matches${finished.length?" bd-with-previous":""}">${currentRows}</div>`:"");
 const start=list.querySelector(".bd-current-matches")?.offsetTop;
 if(reset||pendingInitialScroll){showUpcomingFirst()}
 else if(start!=null&&oldStart!=null&&oldTop>=oldStart-1){list.scrollTop=start+oldTop-oldStart}
 else{list.scrollTop=oldTop}
}
function render(){
 const b=doc.board;const rows=Object.values(doc.history.fixtures||{});
 const today=HomeVisual.beijingDay();
 const upcoming=rows.filter(r=>isUpcoming(r)&&HomeVisual.withinScheduleHorizon(r.date,today)&&
   (r.markets?.handicap?.source===("https://www.bjlot.com.cn/data/200ParlayGetGame_"+r.issue+".xml")||r.markets?.handicap?.source==="https://trade.500.com/bjdc/"||r.markets?.handicap?.source==="https://www.okooo.com/danchang/")&&
   Number.isFinite(Date.parse(r.markets.handicap.observed_at))&&Date.parse(r.markets.handicap.observed_at)>=Date.parse("2026-12-24T14:56:00+08:00")&&Date.parse(r.markets.handicap.observed_at)<=Date.now());
 const preview=northPreviewRows(doc.publicRows||[],rows);
 const latest=HomeVisual.defaultScheduleDate(upcoming.concat(preview).map(r=>r.date),today);
 const days=[...new Set([...rows.concat(preview).map(r=>r.date).filter(d=>d<=today||HomeVisual.withinScheduleHorizon(d,today)),latest])].sort();
 if(!manualNorthDate||!days.includes(currentDate)){if(!days.includes(currentDate))manualNorthDate=false;currentDate=latest;}
 $("bdDays").innerHTML=HomeVisual.datePicker(days,currentDate);
 $("bdIssue").textContent="第 "+(b.current_issue||preview[0]?.issue||"—")+" 期";
 $("bdHealth").textContent=preview.length||rows.length?(String(b.source||"").includes("bjlot.com.cn")?"官方赛程已更新":"赛程已更新 · 彩果以北京体彩网为准"):"待更新";
 const selected=rowsFor(currentDate);
 const sell=rows.filter(isLive).length;
 const settled=b.settled??0, pending=b.pending??0;
 if($("bdOverview")){
  $("bdOverview").hidden=!(sell||settled||pending);
  $("bdOverview").innerHTML=`<div><b>${sell}</b><small>在售</small></div><div><b>${settled}</b><small>本期已开奖</small></div><div><b>${pending}</b><small>本期待开奖</small></div>`;
 }
 if($("bdCounts"))$("bdCounts").textContent="";
 renderMatches(selected);
 renderSlip();
 window.NorthPaperCombo?.render(b,currentDate);
 window.ComboAudit?.north(b);
 results(searchedRows(selected));combos();stats();paper();
}
async function activate(force=false){
 if(pendingInitialScroll&&!root.hidden)requestAnimationFrame(showUpcomingFirst);
 if(doc&&Date.now()-loadedAt<60000&&!force){if(!root.hidden)requestAnimationFrame(refreshScrollCaps);return true}
 while(northReadPromise){
  if(!force)return northReadPromise;
  try{await northReadPromise}catch{}
 }
 const pending=readNorth(force);northReadPromise=pending;
 try{return await pending}finally{if(northReadPromise===pending)northReadPromise=null}
}
function acceptNorthSnapshot(next,force){
 const previousDoc=doc;
 const previousView=[currentDate,manualNorthDate,renderedDay,renderedPhases,lastSearch,pendingInitialScroll,renderedAllFinished,bdSize];
 const matches=$("bdMatches");
 const previousScroll=matches.scrollTop;
 const changed=!doc||doc.board.snapshot_id!==next.board.snapshot_id||JSON.stringify(doc.publicResults)!==JSON.stringify(next.publicResults);
 renderSnapshot(()=>{
  doc=next;
  if(changed||force)render();
  else window.NorthPaperCombo?.render(doc.board,currentDate);
 },()=>{
  doc=previousDoc;
  [currentDate,manualNorthDate,renderedDay,renderedPhases,lastSearch,pendingInitialScroll,renderedAllFinished,bdSize]=previousView;
  matches.scrollTop=previousScroll;
 });
 loadedAt=Date.now();
}
async function readNorth(force){
 try{
 const readNorthJson=async path=>{
  const response=await fetch("data/"+path+"?t="+Date.now(),{cache:"no-store",mode:"same-origin",redirect:"error"});
  if(!response.ok)throw new Error(String(response.status));
  return window.PublicData180.decode(await response.json());
 };
 const paths=["beidan/board.json","beidan/history.json","beidan/ledger.json","beidan_comparison.json",
  "beidan/public_schedule.json","beidan/public_results.json"];
 const docs=await Promise.all(paths.map(readNorthJson));
 const [board,h,raw,comparison,schedule,publicScores]=docs;
 if(!docs.every(d=>isResearchEpoch(d)&&d.export_kind==="matchpredict-clean-v1")||board.type!=="beidan"||raw.type!=="beidan-paper-only"||
    comparison.type!=="comparison-only"||!isSnapshotRowList(raw.records)||!isSnapshotRowList(raw.summary)||
    !isSnapshotRowList(comparison.rows)||!comparison.rows.every(row=>
      [row.jc,row.beidan].every(side=>isSnapshotRecord(side)&&(side.roi===null||Number.isFinite(side.roi)))&&
      isSnapshotRecord(row.beidan_baseline)&&Number.isFinite(row.beidan_baseline.count))||
    !isSnapshotRecord(h.fixtures)||!Object.values(h.fixtures).every(isSnapshotRecord)||!isSnapshotRecord(h.predictions)||
    !Number.isFinite(epochTime(board.snapshot_id))||!Number.isFinite(epochTime(board.updated_at))||
    !/^[0-9a-f]{64}$/.test(board.snapshot_digest)||
    !docs.every(d=>d.snapshot_id===board.snapshot_id&&d.snapshot_digest===board.snapshot_digest))throw Error("north snapshot mismatch");
 if(doc&&(epochTime(board.snapshot_id)<epochTime(doc.board.snapshot_id)||epochTime(board.updated_at)<epochTime(doc.board.updated_at)||
    (board.snapshot_id===doc.board.snapshot_id&&board.snapshot_digest!==doc.board.snapshot_digest)))throw Error("north stale snapshot");
 const publicRows=validPublicNorth(schedule),publicResults=validNorthPublicResults(publicScores,h.fixtures);
 if(!publicRows||!publicResults||
    (doc?.publicCheckedAt&&Date.parse(schedule.checked_at)<Date.parse(doc.publicCheckedAt)))throw Error("north auxiliary data invalid");
 const predictions=Object.fromEntries(Object.entries(h.predictions||{}).map(([id,p])=>[id,validNorthPrediction(h.fixtures?.[id],p)]).filter(([,p])=>p));
 const records=raw.records.filter(o=>validNorthOrder(h,o));
 acceptNorthSnapshot({board,history:{...h,predictions},ledger:{...raw,records,summary:records.length===raw.records.length?raw.summary:[]},comparison,publicRows,publicResults,publicCheckedAt:schedule.checked_at},force);
 return true;
 }catch(e){$("bdHealth").textContent="数据待同步";if(!doc)$("bdMatches").innerHTML=empty("北单独立数据库暂未读取成功，竞彩数据不受影响。");return false}
}
function slipCap(legs){
 const market=legs[0]?.market;
 if(legs.some(l=>l.market!==market))return 0;
 if(market==="score")return 3;
 if(["goals","odd_even","half_full"].includes(market))return 6;
 return 15;
}
function toggleBet(id,market,key){
 const row=doc.history.fixtures?.[id];
 if(!row||!isLive(row))return;
 const sp=quoteSp(row,market,key);
 if(!(marketKeys[market]||[]).includes(key)||!sp)return;
 const pick={key,label:fmt(market,key),sp};
 const current=bdSlip.get(id);
 if(current&&current.market===market){
  const picks=current.picks.some(p=>p.key===key)?current.picks.filter(p=>p.key!==key):current.picks.concat(pick);
  if(picks.length)bdSlip.set(id,{market,picks,home:row.home,away:row.away,no:row.no});
  else bdSlip.delete(id);
 }else bdSlip.set(id,{market,picks:[pick],home:row.home,away:row.away,no:row.no});
 renderMatches(rowsFor(currentDate));renderSlip();
}
function renderSlip(){
 const box=$("bdSlip");
 if(!box)return;
 const legs=[...bdSlip.entries()].map(([id,leg])=>({id,...leg}));
 const cap=slipCap(legs);
 bdSize=legs.length;
 const ready=legs.length>=1&&legs.length<=cap;
 const product=legs.reduce((n,leg)=>n*(leg.picks[0]?.sp||0),1);
 const limitNote=!cap?" · 请只选同一种玩法":legs.length>cap?" · 超过本单上限 "+cap+" 关":"";
 box.innerHTML=`<div class="bd-slip-legs">${legs.length?legs.map(leg=>`<p>${String(leg.no).padStart(3,"0")} ${esc(leg.home)} vs ${esc(leg.away)} · ${esc(label[leg.market]||leg.market)} · ${esc(leg.picks.map(p=>p.label+(p.sp?" "+p.sp.toFixed(2):"")).join(" / "))}</p>`).join(""):"<p>纸面模拟：选几场就是几关。比分暂按已知规则最多3关，进球数等最多6关。</p>"}</div>${legs.length?`<p class="bd-muted">已选 ${legs.length} · ${legs.length}关${limitNote}${ready&&product>1?" · 参考SP乘积 "+product.toFixed(2):""}</p>`:""}<button type="button" id="bdSlipSave" ${ready?"":"disabled"}>确定组合</button> <button type="button" id="bdSlipPaper" ${ready?"":"disabled"}>记入模拟</button> <button type="button" id="bdSlipClear">清空</button><div id="bdSlipSaved"></div>`;
 try{
  const saved=JSON.parse(sessionStorage.getItem("mp-clean-v1-bd-paper-slips")||"[]");
  if(Array.isArray(saved)&&saved.length)$("bdSlipSaved").innerHTML=saved.slice(-5).reverse().map(item=>`<p>${esc(item.text)}</p>`).join("");
 }catch{}
 renderMixedPaper();
}
function slipText(legs){
 return bdSize+"关 · "+legs.map(leg=>String(leg.no).padStart(3,"0")+" "+(label[leg.market]||leg.market)+" "+leg.picks.map(p=>p.label).join("/")).join(" + ");
}
function northFixture(leg){
 const fixtures=doc?.history?.fixtures||{};
 if(leg?.id&&fixtures[leg.id])return fixtures[leg.id];
 return Object.values(fixtures).find(row=>row.no===leg?.no&&(!leg.issue||row.issue===leg.issue))||null;
}
function settleMixedPaper(item){
 const legs=Array.isArray(item?.legs)?item.legs:[];
 const stake=Number(item?.stake)||100;
 if(!legs.length)return {status:"pending"};
 let units=1,restored=1,product=1,voids=0,miss=false;
 for(const leg of legs){
  const row=northFixture(leg),market=row?.markets?.[leg.market];
  // Public scores stay pending. Only an official draw can settle this paper row.
  if(!market||market.official_confirmation!==true)return {status:"pending"};
  const picks=Array.isArray(leg.picks)?leg.picks:[];
  units*=Math.max(1,picks.length);
  if(market.status==="void"){voids+=1;restored*=Math.max(1,picks.length);continue}
  const sp=Number(market.draw_sp);
  if(market.status!=="settled"||!Number.isFinite(sp)||sp<=0)return {status:"pending"};
  if(!picks.includes(market.winning))miss=true;
  else product*=sp;
 }
 if(voids===legs.length)return {status:"void",hit:null,ret:stake,net:0};
 if(miss)return {status:"settled",hit:false,ret:0,net:-stake};
 const ret=Math.round((stake/units)*restored*product*0.65*100)/100;
 return {status:"settled",hit:true,ret,net:Math.round((ret-stake)*100)/100};
}
function renderMixedPaper(){
 const box=$("bdMixedPaper");
 if(!box)return;
 let rows=[];
 try{rows=JSON.parse(localStorage.getItem("mp-clean-v1-bd-paper-records")||"[]")}catch{}
 if(!Array.isArray(rows)||!rows.length){box.innerHTML=empty("还没有混买模拟。在北单页选好不同场次后，点记入模拟。");return}
 box.innerHTML=rows.slice().reverse().map(item=>{
  const settled=settleMixedPaper(item);
  const state=settled.status==="void"?"作废":settled.status!=="settled"?"待开奖":settled.hit?"✓ 中":"× 未中";
  const note=settled.status==="settled"?` · 返还 ${money(settled.ret)} · ${signed(settled.net)}`:settled.status==="void"?" · 退回":"";
  const at=Date.parse(item.at);
  const when=Number.isFinite(at)?new Date(at+8*3600000).toISOString().replace("T"," ").slice(0,16):"";
  return `<div class="bd-paper-row"><div><b>${esc(item.text)}</b><small>模拟 ${money(item.stake||100)} · ${esc(when)} · 开奖SP×65%${note}</small></div><div><b class="${settled.status==="settled"?netClass(settled.net):""}">${state}</b></div></div>`;
 }).join("");
}
function validSlip(){
 return [...bdSlip].every(([id,leg])=>{
  const row=doc.history.fixtures?.[id];
  return row&&isLive(row)&&leg.picks.every(p=>p.sp===quoteSp(row,leg.market,p.key));
 });
}
function saveSlip(){
 if(!validSlip())return;
 const legs=[...bdSlip.values()];
 if(legs.length<1||legs.length>slipCap(legs))return;
 const text=slipText(legs);
 let saved=[];
 try{saved=JSON.parse(sessionStorage.getItem("mp-clean-v1-bd-paper-slips")||"[]")}catch{}
 if(!Array.isArray(saved))saved=[];
 saved.push({text,at:new Date().toISOString()});
 sessionStorage.setItem("mp-clean-v1-bd-paper-slips",JSON.stringify(saved.slice(-20)));
 bdSlip.clear();
 renderMatches(rowsFor(currentDate));renderSlip();
 if(typeof showToast==="function")showToast("组合已保存");
}
function paperSlip(){
 if(!validSlip())return;
 const legs=[...bdSlip.values()];
 if(legs.length<1||legs.length>slipCap(legs))return;
 let rows=[];
 try{rows=JSON.parse(localStorage.getItem("mp-clean-v1-bd-paper-records")||"[]")}catch{}
 if(!Array.isArray(rows))rows=[];
 rows.push({text:slipText(legs),stake:100,at:new Date().toISOString(),status:"pending",legs:[...bdSlip.entries()].map(([id,leg])=>({id,issue:doc.history.fixtures?.[id]?.issue,no:leg.no,market:leg.market,picks:leg.picks.map(p=>p.key)}))});
 localStorage.setItem("mp-clean-v1-bd-paper-records",JSON.stringify(rows.slice(-40)));
 bdSlip.clear();
 renderMatches(rowsFor(currentDate));renderSlip();
 if(typeof showToast==="function")showToast("已记入北单模拟");
}
$("bdSearchToggle").addEventListener("click",()=>{
 const input=$("bdSearch");
 const open=input.parentElement.hidden;
 input.parentElement.hidden=!open;
 $("bdSearchToggle").setAttribute("aria-expanded",String(open));
 if(open)input.focus();
 else if(input.value){input.value="";input.dispatchEvent(new Event("input"))}
});
$("bdSearch").addEventListener("input",()=>{if(!doc)return;matchSearch=$("bdSearch").value;const rows=rowsFor(currentDate);renderMatches(rows);results(searchedRows(rows));renderSlip()});
$("bdMarketSelect")?.addEventListener("change",()=>{if(!doc)return;marketView=$("bdMarketSelect").value;renderMatches(rowsFor(currentDate))});
root.addEventListener("toggle",e=>{
 const item=e.target.closest?.("details.bd-fixture[data-match]");
 if(!item||e.target!==item)return;
 if(item.open)openMatches.add(item.dataset.match);else openMatches.delete(item.dataset.match);
},true);
let northSwipe=null;
$("bdMatches").addEventListener("touchstart",e=>{const t=e.changedTouches[0];northSwipe={x:t.clientX,y:t.clientY}},{passive:true});
$("bdMatches").addEventListener("touchend",e=>{
 if(!northSwipe)return;
 const t=e.changedTouches[0],dx=t.clientX-northSwipe.x,dy=t.clientY-northSwipe.y;northSwipe=null;
 if(Math.abs(dx)<56||Math.abs(dx)<Math.abs(dy)*1.3)return;
 const step=root.querySelector(dx<0?'#bdDays button[aria-label="下一比赛日"]':'#bdDays button[aria-label="上一比赛日"]');
 if(step&&!step.disabled)step.click();
},{passive:true});
for(const page of [root,simRoot])page.addEventListener("click",e=>{
 const historyLink=e.target.closest(".bd-history-links a");
 if(historyLink){e.preventDefault();const target=$(historyLink.getAttribute("href").slice(1));if(target){target.open=true;target.scrollIntoView({block:"start"});}return}
 const date=e.target.closest("#bdDays button[data-issue]");if(date){manualNorthDate=true;currentDate=date.dataset.issue;render();return}
 const bet=e.target.closest("[data-bd-bet]");if(bet&&doc){e.preventDefault();toggleBet(bet.dataset.bdBet,bet.dataset.bdMarket,bet.dataset.bdKey);return}
 if(e.target.id==="bdSlipSave"){saveSlip();return}
 if(e.target.id==="bdSlipPaper"){paperSlip();return}
 if(e.target.id==="bdSlipClear"){bdSlip.clear();renderMatches(rowsFor(currentDate));renderSlip();return}
 const mt=e.target.closest("[data-bd-model]");if(mt&&doc){model=mt.dataset.bdModel;for(const b of simRoot.querySelectorAll("[data-bd-model]")){b.classList.toggle("active",b===mt);b.setAttribute("aria-pressed",String(b===mt))}paper();return}

});
function selectSimulation(m){
 simMarket=m==="beidan"?"beidan":"jc";
 $("jcSimulationPanel").hidden=simMarket==="beidan";
 $("bdPaper").hidden=simMarket!=="beidan";
 for(const b of simRoot.querySelectorAll("[data-sim-market]")){
 const active=b.dataset.simMarket===simMarket;
 b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active));
 }
 if(document.querySelector(".nav .active")?.dataset.page==="sim"){
 document.documentElement.classList.toggle("beidan-page-active",simMarket==="beidan");
 }
 if(simMarket==="beidan")activate();
}
simRoot.querySelectorAll("[data-sim-market]").forEach(b=>b.addEventListener("click",()=>selectSimulation(b.dataset.simMarket)));
document.querySelector('.nav button[data-page="sim"]')?.addEventListener("click",()=>selectSimulation(simMarket));
window.addEventListener("resize",refreshScrollCaps);
root.addEventListener("toggle",()=>requestAnimationFrame(refreshScrollCaps),true);
setInterval(()=>{if(!root.hidden||(simMarket==="beidan"&&simRoot.style.display==="block"))activate()},60000);
setInterval(()=>{if(!root.hidden&&doc)renderMatches(rowsFor(currentDate),true)},15000);
window.addEventListener("observation-review-ready",()=>{if(doc&&!root.hidden)render()});
window.BeidanUI={activate};
if(location.hash==="#beidan")document.querySelector('.nav button[data-page="beidan"]')?.click();
if(location.hash==="#beidan-stats"){document.querySelector('.nav button[data-page="beidan"]')?.click();requestAnimationFrame(()=>document.querySelector(".bd-statistics")?.scrollIntoView({block:"start"}))}
if(location.hash==="#beidan-sim"){document.querySelector('.nav button[data-page="sim"]')?.click();selectSimulation("beidan")}
})();
