'use strict';
const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const defaults=[{id:'wordle',name:'Wordle',url:'https://www.nytimes.com/games/wordle/index.html',rule:'low',icon:'🟩'},{id:'connections',name:'Connections',url:'https://www.nytimes.com/games/connections',rule:'low',icon:'🟨'},{id:'krillion',name:'Krillion',url:'https://krillion.io',rule:'high',icon:'🦐'},{id:'noillirk',name:'Noillirk',url:'https://playdaily.org/noillirk',rule:'high',icon:'🎈'}];
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}},write=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
let connectionState='connecting', backgroundReading=false, generation=0, pendingRender=false, lastSyncAt=0;
let config=read('dd-config',{}), data=read('dd-data',{names:['Player 1','Player 2'],games:defaults,scores:{}}), tab='Today', player=read('dd-player',0), busy=false;
const CENTRAL='America/Chicago';
const formatters=new Map();
function formatter(tz,kind){const k=tz+'|'+kind;if(!formatters.has(k))formatters.set(k,new Intl.DateTimeFormat('en-US',kind==='date'?{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}:{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));return formatters.get(k)}
const day=(d=new Date(),tz=CENTRAL)=>{const parts=Object.fromEntries(formatter(tz,'date').formatToParts(d).map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}`;};
const RESET_ZONES={'America/Chicago':'Central Time','America/New_York':'Eastern Time','America/Denver':'Mountain Time','America/Los_Angeles':'Pacific Time','America/Phoenix':'Arizona Time','UTC':'UTC','Europe/London':'London','Europe/Paris':'Central European Time','Asia/Tokyo':'Japan Time','Australia/Sydney':'Sydney'};
const validReset=(tz,t)=>Object.hasOwn(RESET_ZONES,tz)&&typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
function resetSettings(g){const host=(()=>{try{return new URL(g.url).hostname.toLowerCase().replace(/^www\./,'')}catch{return ''}})();const tz=g.id==='noillirk'?'UTC':g.id==='krillion'||host==='wonderhop.io'?'America/New_York':CENTRAL;return validReset(g.reset_tz,g.reset_time)?{tz:g.reset_tz,time:g.reset_time}:{tz,time:'00:00'}}
function gameDay(g,d=new Date()){const {tz,time}=resetSettings(g);const date=day(d,tz);const parts=Object.fromEntries(formatter(tz,'time').formatToParts(d).map(p=>[p.type,p.value]));return `${parts.hour}:${parts.minute}`<time?shiftDay(date,-1):date;}
function resetLabel(g){const {tz,time}=resetSettings(g);return `${time} ${RESET_ZONES[tz]}`}
function resetFields(g,prefix){const {tz,time}=resetSettings(g);return `<label>Daily reset time (24-hour)</label><input type="time" id="${prefix}time" value="${time}" required><label>Reset time zone</label><select id="${prefix}tz">${Object.entries(RESET_ZONES).map(([v,n])=>`<option value="${v}" ${v===tz?'selected':''}>${n}</option>`).join('')}</select><small>Dates follow the reset time in the selected zone, including daylight saving changes.</small>`}

const shiftDay=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
let date=day(), historical=false;
let rooms=read('dd-rooms',[]); const rememberRoom=()=>{if(!config.room)return;let r={...config,player,label:data.names[1-player]};rooms=rooms.filter(x=>x.room!==r.room);rooms.push(r);write('dd-rooms',rooms)};
let allRooms=read('dd-all-rooms',true);
async function switchRoom(code){if(busy)return;generation++;rememberRoom();connectionState='connecting';let r=rooms.find(x=>x.room===code);if(!r)return;config={url:r.url,api:r.api,room:r.room};player=r.player;write('dd-config',config);write('dd-player',player);data=read('dd-cache-'+code,{names:['Player 1','Player 2'],games:defaults,scores:{}});render();await sync()}

const activeGames=()=>data.games.filter(g=>!g.archived);
const hasScores=id=>Object.values(data.scores).some(r=>r.game===id);
const httpsURL=u=>{try{const x=new URL(u);return x.protocol==='https:'&&!!x.hostname&&!x.username&&!x.password}catch{return false}};
const key=(d,g,p)=>`${d}|${g}|${p}`, score=(d,g,p)=>data.scores[key(d,g,p)]?.value, present=v=>v!==undefined&&v!==null;
function outcome(g,a,b){if(!present(a)||!present(b))return null;if(a===b)return -1;if(a==='DNF')return 1;if(b==='DNF')return 0;return (g.rule==='low'?Number(a)<Number(b):Number(a)>Number(b))?0:1}
function stats(filter=()=>true){let wins=[0,0,0],days=new Set();for(const r of Object.values(data.scores))if(filter(r))days.add(r.date+'|'+r.game);for(const x of days){let [d,id]=x.split('|'),g=data.games.find(z=>z.id===id);if(!g)continue;let w=outcome(g,score(d,id,0),score(d,id,1));if(w!==null)wins[w===-1?2:w]++}return wins}
function streak(p){const today=day();let days=new Set(Object.values(data.scores).filter(r=>r.player===p&&present(r.value)).map(r=>r.played_on||r.date).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<=today));let d=new Date(day()+'T12:00:00Z'),n=0,max=0;const prev=()=>d.setUTCDate(d.getUTCDate()-1),fmt=()=>d.toISOString().slice(0,10);if(!days.has(fmt()))prev();while(days.has(fmt())){n++;prev()}let run=0,last='';for(let v of [...days].sort()){run=last&&Date.parse(v)-Date.parse(last)===86400000?run+1:1;max=Math.max(max,run);last=v}return [n,max]}
let noticeTimer;const notice=s=>{clearTimeout(noticeTimer);$('notice').textContent=s;if($('score-dialog')?.open)$('dialog-notice').textContent=s;if($('join-dialog')?.open)$('join-status').textContent=s;if(/^(Saved in \d+ competition\(s\)\.|Scores refreshed\.|Local scores refreshed\.)$/.test(s))noticeTimer=setTimeout(()=>{$('notice').textContent=''},3000)};const online=()=>!!(config.url&&config.api&&config.room);
async function rpc(name,args,c=config){let r=await fetch(c.url.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:c.api,'Content-Type':'application/json'},body:JSON.stringify({room_code:c.room,...args})});if(!r.ok)throw Error((await r.text()).slice(0,250));return r.json()}
async function sync(background=false){
 if(!online()||busy||(background&&(backgroundReading||editing())))return;
 const requestConfig={...config}, stamp=++generation;
 if(background)backgroundReading=true;else busy=true;
 lastSyncAt=Date.now();
 try{
  const r=await rpc('duel_read',{},requestConfig);
  if(stamp!==generation||config.room!==requestConfig.room)return;
  if(r&&JSON.stringify(r)!==JSON.stringify(data)){data=r;write('dd-data',data);write('dd-cache-'+config.room,data);pendingRender=true}
  if(!background||!rooms.some(x=>x.room===config.room))rememberRoom();
  connectionState='connected';
  if(!background||(!editing()&&pendingRender))render();
  updateConnection();
 }catch(e){if(stamp===generation){connectionState='error';updateConnection();notice('Sync failed: '+e.message)}}
 finally{if(background)backgroundReading=false;else busy=false}
}
// Invitation links carry only the public API key, room code and intended player.
// Credentials are kept in the URL fragment and removed from the visible URL after use.
function publicInviteKey(key){
 if(typeof key!=='string'||key.length>4096)return false;
 if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return true;
 try{
   const parts=key.split('.');if(parts.length!==3||!parts.every(x=>/^[A-Za-z0-9_-]+$/.test(x)))return false;
   const payload=JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));
   return payload.role==='anon';
 }catch{return false}
}
function validInviteConfig(c){
 return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(c.url||'')&&/^[a-f0-9]{48}$/.test(c.room||'')&&publicInviteKey(c.api)&&[0,1].includes(c.player);
}
function createInviteURL(c,target,base=location.href){
 const invite={...c,player:target};
 if(!validInviteConfig(invite))throw Error('An invitation requires a valid room and a Supabase publishable or anon key, not a secret key.');
 const u=new URL(base);u.search='';u.hash=new URLSearchParams({invite:'1',project:c.url,key:c.api,room:c.room,player:String(target)}).toString();return u.href;
}
function readInvite(hash){
 const p=new URLSearchParams(hash.replace(/^#/,''));
 if(!p.has('invite'))return null;
 if(p.get('invite')!=='1'||!['0','1'].includes(p.get('player')))throw Error('Invalid invitation.');
 const c={url:p.get('project'),api:p.get('key'),room:p.get('room'),player:Number(p.get('player'))};
 if(!validInviteConfig(c))throw Error('Invalid invitation.');
 return c;
}
function cleanInviteURL(){try{history.replaceState(history.state,'',location.pathname+location.search)}catch{}}
function openInvite(target=1-player){
 if(!online()||connectionState!=='connected'){notice('Connect and sync your competition before inviting someone.');return;}
 try{
   $('invite-link').value=createInviteURL(config,target);
   $('invite-title').textContent=target===player?'My connection link':'Invite '+data.names[target];
   $('invite-description').textContent=target===player?'Copy this link to connect your own Home Screen app as '+data.names[player]+'.':data.names[player]+' vs. '+data.names[target]+'. The link opens this room as '+data.names[target]+'.';
   $('invite-status').textContent='';$('invite-dialog').showModal();
 }catch(e){notice(e.message)}
}
async function copyInvite(){
 const field=$('invite-link');
 try{await navigator.clipboard.writeText(field.value);$('invite-status').textContent='Link copied! Send it privately.';}
 catch{field.focus();field.select();$('invite-status').textContent='Link selected. Copy it, then send it privately.';}
}
// Hosted competitions are kept separately from rooms that the device actually plays in.
let hostedRooms=read('dd-hosted-rooms',[]),pendingHosted=null;
function renderHostedRooms(){
 $('hosted-list').innerHTML=hostedRooms.length?`<h3>Competitions you created</h3>${hostedRooms.map((r,i)=>`<div class="hosted-room"><strong>${esc(r.names[0])} vs. ${esc(r.names[1])}</strong><div class="actions"><button class="alt" data-hosted-copy="${i}" data-player="0">Copy ${esc(r.names[0])}'s link</button><button class="alt" data-hosted-copy="${i}" data-player="1">Copy ${esc(r.names[1])}'s link</button></div></div>`).join('')}`:'';
}
function openHosted(){
 if(!online()||connectionState!=='connected'){notice('Connect and sync your own competition first.');return;}
 if(!validInviteConfig({...config,player:0})){notice('Use a Supabase publishable or anon key to create invitation links.');return;}
 $('hosted-status').textContent='';$('hosted-manual').hidden=true;renderHostedRooms();$('hosted-dialog').showModal();
}
async function createHosted(){
 if(busy)return;
 const names=[$('hosted-name0').value.trim(),$('hosted-name1').value.trim()];
 const status=$('hosted-status');
 if(names.some(n=>!n||n.length>80)||names[0].toLowerCase()===names[1].toLowerCase()){status.textContent='Enter two different player names (up to 80 characters each).';return;}
 if(!online()||connectionState!=='connected'||!validInviteConfig({...config,player:0})){status.textContent='Connect and sync your own competition first.';return;}
 busy=true;$('hosted-create').disabled=true;status.textContent='Creating competition…';
 try{
   // Reuse the random room code if a previous create attempt was interrupted.
   if(!pendingHosted||pendingHosted.url!==config.url||pendingHosted.api!==config.api||JSON.stringify(pendingHosted.names)!==JSON.stringify(names)){
     pendingHosted={url:config.url,api:config.api,room:Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join(''),names};
   }
   const {names:requested,...target}=pendingHosted;
   await rpc('duel_read',{},target);
   const result=await rpc('duel_change',{kind:'names',payload:requested},target);
   if(!result||JSON.stringify(result.names)!==JSON.stringify(requested))throw Error('Names were not saved.');
   const record={...target,names:requested};
   hostedRooms=[record,...hostedRooms.filter(r=>r.room!==record.room)];
   pendingHosted=null;
   let saved=true;try{write('dd-hosted-rooms',hostedRooms)}catch{saved=false}
   renderHostedRooms();$('hosted-name0').value='';$('hosted-name1').value='';$('hosted-manual').hidden=true;
   status.textContent=saved?'Competition created! Copy each person’s own link below.':'Competition created. Copy both links now; this browser could not save them for later.';
 }catch{status.textContent='Could not finish creating the competition. Retry with the same names.';}
 finally{busy=false;$('hosted-create').disabled=false;}
}
async function copyHosted(index,target){
 const r=hostedRooms[index];if(!r||![0,1].includes(target))return;
 let link;try{link=createInviteURL(r,target)}catch{$('hosted-status').textContent='Unable to generate this link.';return;}
 try{await navigator.clipboard.writeText(link);$('hosted-manual').hidden=true;$('hosted-status').textContent=r.names[target]+'’s invitation copied. Send it privately.';}
 catch{$('hosted-manual').hidden=false;const field=$('hosted-link');field.value=link;field.focus();field.select();$('hosted-status').textContent='Copy the selected link for '+r.names[target]+'.';}
}
async function acceptInvite(hash=location.hash||'',fromAddress=true){
 let incoming;
 try{incoming=readInvite(hash)}catch{if(fromAddress)cleanInviteURL();notice('This invitation is invalid. Ask for a new link.');return false;}
 if(!incoming)return false;
 if(busy){notice('Another sync is in progress. Reload this invitation once it finishes.');return false;}
 if(online()&&(config.room!==incoming.room||config.url.replace(/\/$/,'')!==incoming.url.replace(/\/$/,'')||player!==incoming.player)){
   if(!confirm('Join the invited competition as the invited player? Your existing saved rooms will be kept.')){if(fromAddress)cleanInviteURL();notice('Invitation cancelled.');return false;}
 }
 // Do not replace the existing room until Supabase successfully returns the invited room.
 busy=true;generation++;
 try{
   const {player:target,...next}=incoming;
   const result=await rpc('duel_read',{},next);
   if(!result||!Array.isArray(result.names)||result.names.length!==2||!Array.isArray(result.games)||!result.scores||typeof result.scores!=='object')throw Error('Invalid room response');
   if(online()){
     // Avoid automatically sharing the invited person's scores with rooms saved by a different player.
     if(data.names[player]!==result.names[target]){allRooms=false;write('dd-all-rooms',false)}
     rememberRoom();
   }else write('dd-local-backup',data);
   config=next;player=target;data=result;tab='Today';historical=false;date=day();
   write('dd-config',config);write('dd-player',player);write('dd-data',data);write('dd-cache-'+config.room,data);rememberRoom();
   connectionState='connected';lastSyncAt=Date.now();if(fromAddress)cleanInviteURL();
   if($('join-dialog').open){$('join-link').value='';$('join-dialog').close();}
   if($('invite-dialog').open)$('invite-dialog').close();
   if($('score-dialog').open)$('score-dialog').close();
   render();notice('Joined as '+data.names[player]+'!');return true;
 }catch{if(fromAddress)cleanInviteURL();notice('Could not join the invitation. Check your connection and try the original invitation again.');return false;}
 finally{busy=false}
}

function openJoinDialog(){
 $('join-link').value='';$('join-status').textContent='';$('join-dialog').showModal();
}
function invitationHash(value){
 const u=new URL(value.trim());
 const normalize=p=>p.replace(/index\.html$/,'').replace(/\/$/,'');
 if(u.protocol!=='https:'||u.origin!==location.origin||normalize(u.pathname)!==normalize(location.pathname)||u.username||u.password||!readInvite(u.hash))throw Error('Invalid invite');
 return u.hash;
}
async function joinFromInput(){
 if(busy)return;
 const status=$('join-status');
 let hash;
 try{hash=invitationHash($('join-link').value)}catch{status.textContent='Paste the complete invitation link you received for this Daily Duel site.';return;}
 status.textContent='Connecting…';$('join-submit').disabled=true;
 try{await acceptInvite(hash,false)}finally{$('join-submit').disabled=false}
}
// Match custom games across rooms without changing stored IDs or history.
function canonicalGameURL(value){try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return '';return u.hostname.toLowerCase().replace(/^www\./,'')+(u.port?':'+u.port:'')+u.pathname.replace(/\/+$/,'')+(u.search||'')+(u.hash||'')}catch{return ''}}
function matchingGame(source,games){
  if(!source)return {reason:'source game missing'};
  const exact=games.find(g=>g.id===source.id);
  const url=canonicalGameURL(source.url);
  const candidates=exact?[exact]:url?games.filter(g=>canonicalGameURL(g.url)===url):[];
  const active=candidates.filter(g=>!g.archived&&g.rule===source.rule);
  if(active.length===1)return {game:active[0]};
  return {reason:active.length>1?'multiple matching games':!candidates.length?'matching game not found':candidates.every(g=>g.archived)?'game archived':'scoring rules differ or game archived'};
}
async function mutate(kind,payload){
 if(busy){notice('Sync in progress; try again.');return;}generation++;busy=true;
 try{
  if(online()){data=await rpc('duel_change',{kind,payload});connectionState='connected'}else apply(data,kind,payload);
  write('dd-data',data);if(online()){write('dd-cache-'+config.room,data);rememberRoom()}
  let failures=[],skipped=[],count=1;
  if(kind==='score'&&online()&&allRooms){
   const source=data.games.find(g=>g.id===payload.game);
   for(const r of rooms.filter(x=>x.room!==config.room)){
    const label=r.label||'another competition';
    try{
     const other=await rpc('duel_read',{},r);
     const match=matchingGame(source,other.games);
     if(!match.game){skipped.push(label+' ('+match.reason+')');continue}
     if(![0,1].includes(r.player)){skipped.push(label+' (player not selected)');continue}
     if(resetSettings(source).tz!==resetSettings(match.game).tz||resetSettings(source).time!==resetSettings(match.game).time){skipped.push(label+' (reset settings differ)');continue}
     if(!valid(match.game,String(payload.value))||payload.date>gameDay(match.game)){skipped.push(label+' (invalid score or date)');continue}
     const updated=await rpc('duel_change',{kind,payload:{...payload,game:match.game.id,player:r.player}},r);
     write('dd-cache-'+r.room,updated);count++;
    }catch(e){failures.push(label)}
   }
  }
  if(kind==='score'){drafts.delete(draftKey(payload.game,payload.date,payload.player));if($('score-dialog')?.open)$('score-dialog').close();}
  render();if(kind==='score')$('score-box-'+payload.game)?.focus();notice('Saved in '+count+' competition(s).'+(skipped.length?' Not copied to '+skipped.join(', ')+'. Check Manage Games.':'')+(failures.length?' Sync failed in '+failures.join(', ')+'. Retry the score.':''));
 }catch(e){notice('Not saved: '+e.message)}finally{busy=false}
}
function apply(d,k,p){if(k==='score'){const k=key(p.date,p.game,p.player),old=d.scores[k];d.scores[k]={...p,played_on:old?.played_on||old?.date||day()};}if(k==='game')d.games.push(p);if(k==='names')d.names=p;if(k==='game_edit'){let g=d.games.find(x=>x.id===p.id);Object.assign(g,{name:p.name,url:p.url,rule:p.rule,reset_tz:p.reset_tz,reset_time:p.reset_time})}if(k==='game_archive'){d.games.find(x=>x.id===p.id).archived=p.archived}if(k==='game_delete'){d.games=d.games.filter(x=>x.id!==p.id)}}
const drafts=new Map();
const draftKey=(id,d,p=player)=>JSON.stringify([config.room||'local',id,d,p]);
function saveDraft(el){drafts.set(draftKey(el.dataset.scoreInput,el.dataset.date),el.value)}
function updateConnection(){const el=$('connection');el.dataset.status=online()?connectionState:'local';el.textContent=online()?(connectionState==='connected'?'Synced':connectionState==='error'?'Sync unavailable':'Connecting…'):'Local only'}
function niceDate(d){return new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',timeZone:'UTC'})}
function scoreEntry(g,d){const id=esc(g.id), v=String(drafts.get(draftKey(g.id,d))??score(d,g.id,player)??'');const attrs=`id="s-${id}" data-score-input="${id}" data-date="${d}" aria-label="${esc(g.name)} score"`;let input;
if(g.id==='wordle'||g.id==='connections'){const word=g.id==='wordle',values=word?[1,2,3,4,5,6]:[0,1,2,3];input=`<select ${attrs}><option value="" ${v===''?'selected':''}>Score (${word?'guesses':'mistakes'})</option>${values.map(n=>`<option value="${n}" ${v===String(n)?'selected':''}>${n} ${word?(n===1?'guess':'guesses'):(n===1?'mistake':'mistakes')}</option>`).join('')}<option value="DNF" ${v==='DNF'?'selected':''}>DNF / failed</option></select>`}
else input=`<input ${attrs} type="text" inputmode="decimal" autocomplete="off" placeholder="Enter score" value="${esc(v)}"><button type="button" class="alt dnf" data-dnf="${id}" title="Mark as did not finish">DNF</button>`;
return `<div class="entry"><label class="sr-only" for="s-${id}">Your score</label><div class="entry-row">${input}<button data-save="${id}" data-date="${d}">${present(score(d,g.id,player))?'Update':'Save'}</button></div></div>`}
function openScoreEditor(id,d){
 const g=data.games.find(x=>x.id===id),dialog=$('score-dialog');
 if(!g||g.archived||dialog.open)return;
 if(d>gameDay(g)){notice('This puzzle has not started yet.');return;}
 $('dialog-title').textContent=g.name;
 $('dialog-player').textContent=data.names[player]+' · '+niceDate(d);
 $('dialog-entry').innerHTML=scoreEntry(g,d);
 $('dialog-notice').textContent='';
 dialog.dataset.draft=draftKey(id,d);
 dialog.showModal();
 const input=$('s-'+id);input.focus();if(input.tagName==='INPUT')input.select();
}
function cancelScoreEditor(){const d=$('score-dialog');drafts.delete(d.dataset.draft);d.close()}
function renderGame(g){
 const d=historical?date:gameDay(g),a=score(d,g.id,0),b=score(d,g.id,1),o=outcome(g,a,b),saved=present(score(d,g.id,player));
 const colors={wordle:'#2a4a3b',connections:'#51415f',krillion:'#263f58',noillirk:'#563a56'};
 const status=g.archived?'Archived':o===-1?'Tie':o!==null?data.names[o]+' wins':saved?'Awaiting opponent':present(score(d,g.id,1-player))?'Your turn':'Not played';
 const tile=(v,i)=>{
   const editable=i===player&&!g.archived, cls='result tile-'+i+(i===player?' current':'')+(o===i?' winner':'')+(editable?' clickable-score':'');
   const inside=`<span class="result-name">${esc(data.names[i])}</span><span class="result-value${String(v??'').length>4?' long-score':''}">${esc(v??(editable?'+':'—'))}</span>${editable?'<span class="score-action">'+(present(v)?'Edit score':'Enter score')+'</span>':''}`;
   return editable?`<button type="button" class="${cls}" id="score-box-${esc(g.id)}" data-open-score="${esc(g.id)}" data-date="${d}" aria-label="${esc((present(v)?'Edit':'Enter')+' '+data.names[i]+' score for '+g.name+(present(v)?': '+v:''))}">${inside}</button>`:`<div class="${cls}">${inside}</div>`;
 };
 return `<section class="game-card ${saved?'saved-card':''}"><div class="row game-top"><div class="game-heading"><div class="game-symbol" style="--game-color:${colors[g.id]||'#443756'}">${esc(g.icon||'🎮')}</div><div><h2 class="game-name">${esc(g.name)}</h2>${d!==date?'<div class="game-meta">Puzzle '+esc(d)+'</div>':''}</div></div>${httpsURL(g.url)?`<a class="play-link" href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">Play ↗</a>`:'<span class="muted">No link</span>'}</div><div class="results-row">${[a,b].map(tile).join('')}</div><div class="row game-status"><span class="pill ${o===-1?'tie':o!==null?'win':''}">${o!==null&&o!==-1&&!g.archived?'🏆 ':''}${esc(status)}</span></div></section>`;
}
function render(){
 pendingRender=false;if(!historical)date=day();const w=stats();updateConnection();$('join-banner').hidden=online();const total=w[0]+w[1];
 $('board').innerHTML=`<section class="standings"><div class="match-label"><h2>All-time wins</h2><span class="muted">${w[2]} ties</span></div><div class="versus">${data.names.map((n,i)=>`<div class="person"><div class="person-name">${esc(n)}</div><div class="score ${i?'pink':'purple'}">${w[i]}</div><div class="streak">🔥 ${streak(i)[0]} day streak</div></div>`).join('')}</div><div class="tally-bar"><span style="width:${total?w[0]/total*100:50}%"></span><span style="flex:1"></span></div></section>`;
 $('selectors').innerHTML=`${online()?`<div><label for="competition" class="sr-only">Competition</label><select id="competition">${(rooms.some(r=>r.room===config.room)?rooms:[...rooms,{room:config.room,label:data.names[1-player]}]).map(r=>`<option value="${esc(r.room)}" ${r.room===config.room?'selected':''}>vs. ${esc(r.label)}</option>`).join('')}</select></div>`:''}<div><label for="player" class="sr-only">Playing as</label><select id="player">${data.names.map((n,i)=>`<option value="${i}" ${i===player?'selected':''}>As ${esc(n)}</option>`).join('')}</select></div>`;
 $('nav').innerHTML=['Today','Stats','History','Setup'].map((t,i)=>`<button class="${tab===t?'selected':''}" data-tab="${t}" ${tab===t?'aria-current="page"':''}>${t==='Setup'?'Settings':t}</button>`).join('');
let h='';
if(tab==='Today'){
 const games=historical?data.games:activeGames(), active=games.filter(g=>!g.archived), done=active.filter(g=>present(score(historical?date:gameDay(g),g.id,player))).length;
 h=`<div class="page-head today-head"><div><h2>${historical?'Past games':'Today’s games'}</h2><p class="muted">${esc(niceDate(date))}</p></div><div class="daily-progress"><span>${done} of ${active.length} played</span><div class="progress-track" role="progressbar" aria-label="Games played" aria-valuemin="0" aria-valuemax="${active.length||1}" aria-valuenow="${done}"><i style="width:${active.length?done/active.length*100:0}%"></i></div>${historical?'<button class="alt" id="today">Back to today</button>':''}</div></div><div class="games-grid">${games.map(renderGame).join('')||'<section>No active games. Add games in Settings.</section>'}</div>`;
}
if(tab==='Stats'){h=`<div class="page-head"><div><h2>Stats</h2><p class="muted">Compare your wins and playing streaks.</p></div></div><div class="stats-layout"><section><h2>Head-to-head</h2>${[['Last 7 days',r=>r.date>=shiftDay(day(),-6)],['This month',r=>r.date.startsWith(day().slice(0,7))],['All time',()=>true]].map(([n,f])=>{let w=stats(f);return `<div class="line"><strong>${n}</strong><div>${esc(data.names[0])} ${w[0]} – ${w[1]} ${esc(data.names[1])} · ${w[2]} ties</div></div>`}).join('')}</section><section><h2>By game</h2>${data.games.map(g=>{let w=stats(r=>r.game===g.id);return `<div class="line"><strong>${esc(g.name)}</strong><div>${w[0]} – ${w[1]} · ${w[2]} ties</div></div>`}).join('')}</section><section><h2>Longest playing streaks</h2>${data.names.map((n,i)=>`<div class="line"><strong>${esc(n)}</strong><div>🔥 ${streak(i)[1]} days</div></div>`).join('')}<p class="muted">Based on first submission dates in Central Time. Older scores use puzzle dates.</p></section></div>`}
if(tab==='History'){let days=[...new Set(Object.values(data.scores).map(r=>r.date))].sort().reverse();h=`<div class="page-head"><div><h2>History</h2><p class="muted">Previous puzzle results.</p></div><div><label for="date">Enter scores for a past puzzle date</label><input id="date" type="date" value="${date}"></div></div><div class="history-grid">${days.map(d=>{let w=stats(r=>r.date===d);return `<section><div class="row"><h2>${esc(niceDate(d))}</h2><span class="pill">${w[0]} – ${w[1]}</span></div>${data.games.filter(g=>[0,1].some(p=>present(score(d,g.id,p)))).map(g=>`<div class="line">${esc(g.name)}<div>${esc(data.names[0])}: ${esc(score(d,g.id,0)??'—')} · ${esc(data.names[1])}: ${esc(score(d,g.id,1)??'—')}</div></div>`).join('')}</section>`}).join('')||'<section>No results yet.</section>'}</div>`}

if(tab==='Setup')h=`<div class="page-head"><div><h2>Settings</h2></div></div><div class="settings-grid"><section><h2>Appearance</h2><label class="checkline"><input type="checkbox" id="motion" ${read('dd-motion',false)?'checked':''}> Animate background (optional)</label><p class="muted">Turn this off for the smoothest performance.</p></section><section><h2>Competition</h2>${online()?`<label class="checkline"><input id="allrooms" type="checkbox" ${allRooms?'checked':''}> Share my scores with all saved competitions</label><div class="actions" style="margin-top:10px"><button id="invite-player">Invite ${esc(data.names[1-player])}</button><button id="newroom" class="alt">New / join room</button><button id="hosted-open" class="alt">Create competition for others</button><button id="copy-my-setup" class="alt">My connection link</button><button id="join-settings" class="alt">Join from invitation</button></div>`:'<p class="muted">Have an invitation? Connect using your link.</p><button id="join-settings" style="margin-top:10px">Join from invitation</button>'}</section><section><h2>Players</h2><div class="grid"><input id="n0" value="${esc(data.names[0])}"><input id="n1" value="${esc(data.names[1])}"></div><button id="names" style="margin-top:10px">Save names</button></section><section><h2>Shared room setup</h2><p class="muted">Use the same Supabase project and private room code on both phones. Anyone with the code can edit either score; keep it private.</p><label>Supabase project URL</label><input id="url" value="${esc(config.url??'')}"><label>Publishable API key (not secret key)</label><input id="api" value="${esc(config.api??'')}"><label>Private room code</label><input id="room" value="${esc(config.room??'')}"><div class="actions" style="margin-top:10px"><button id="generate" class="alt">Generate code</button><button id="connect">Connect</button><button id="disconnect" class="alt">Local mode</button></div><p class="muted">Connecting loads the shared room; existing local scores are not migrated.</p></section>`+manageGames()+'</div>';
$('content').innerHTML=h;}
function manageGames(){return `<section class="manage"><h2>Manage Games</h2><details class="add-game"><summary>＋ Add a game</summary><label>Name</label><input id="gn" maxlength="80"><label>Website</label><input id="gu" placeholder="https://"><label>Winner</label><select id="gr"><option value="low">Lowest score</option><option value="high">Highest score</option></select>${resetFields({},'new-')}<button id="add" style="margin-top:10px">Add game</button></details><p class="muted">Changes apply only to this competition. Archived games keep their scores and statistics. Games with recorded scores cannot be deleted or have their scoring rule changed.</p>${data.games.map(g=>`<details><summary>${esc(g.icon)} ${esc(g.name)}${g.archived?' · Archived':''}</summary><label>Name</label><input id="mn-${esc(g.id)}" maxlength="80" value="${esc(g.name)}"><label>Website</label><input id="mu-${esc(g.id)}" type="url" value="${esc(g.url)}"><label>Winner</label><select id="mr-${esc(g.id)}" ${hasScores(g.id)||defaults.some(x=>x.id===g.id)?'disabled':''}><option value="low" ${g.rule==='low'?'selected':''}>Lowest score</option><option value="high" ${g.rule==='high'?'selected':''}>Highest score</option></select>${resetFields(g,'reset-'+esc(g.id)+'-')}<div class="actions" style="margin-top:10px"><button data-editgame="${esc(g.id)}">Save changes</button><button class="alt" data-archivegame="${esc(g.id)}">${g.archived?'Restore':'Archive'}</button>${!hasScores(g.id)&&!defaults.some(x=>x.id===g.id)?`<button class="alt" data-deletegame="${esc(g.id)}">Delete</button>`:''}</div></details>`).join('')}</section>`}
function valid(g,v){if(v==='DNF')return true;if(v===''||!Number.isFinite(+v)||+v<0)return false;return g.id==='wordle'?Number.isInteger(+v)&&+v>=1&&+v<=6:g.id==='connections'?Number.isInteger(+v)&&+v<=3:true}
function submit(id,d,v){let g=data.games.find(g=>g.id===id);v=v.trim().toUpperCase();if(!g||g.archived||!valid(g,v)||!/^\d{4}-\d{2}-\d{2}$/.test(d)||d>gameDay(g)){notice('Check score and puzzle date.');return}mutate('score',{game:id,date:d,player,value:v==='DNF'?v:+v})}
document.addEventListener('change',e=>{if(e.target.id==='motion'){write('dd-motion',e.target.checked);document.documentElement.classList.toggle('motion',e.target.checked);return}if(e.target.matches('[data-score-input]'))saveDraft(e.target);if(e.target.id==='gu'&&$('new-tz')?.value===CENTRAL&&$('new-time')?.value==='00:00'){$('new-tz').value=resetSettings({url:e.target.value}).tz}if(busy&&['player','competition','date'].includes(e.target.id)){render();notice('Sync in progress; try again.');return}if(e.target.id==='player'){player=+e.target.value;write('dd-player',player);rememberRoom();render()}if(e.target.id==='competition')switchRoom(e.target.value);if(e.target.id==='allrooms'){allRooms=e.target.checked;write('dd-all-rooms',allRooms)}if(e.target.id==='date'){if(e.target.value){date=e.target.value;historical=true;tab='Today';render()}}});
document.addEventListener('click',async e=>{let b=e.target.closest('button');if(!b)return;if(b.id==='refresh-now'){if(busy||backgroundReading){notice('Refresh already in progress.');return}if(tab==='Setup'||$('score-dialog')?.open||document.querySelector('details[open]')){notice('Finish editing or return to Today before refreshing.');return}if(!online()){render();notice('Local scores refreshed.');return}await sync();if(connectionState==='connected')notice('Scores refreshed.');return}if(busy){notice('Sync in progress; please try again.');return}if(b.id==='join-open'||b.id==='join-settings'){openJoinDialog();return;}if(b.id==='join-submit'){await joinFromInput();return;}if(b.id==='join-cancel'){$('join-link').value='';$('join-dialog').close();return;}if(b.id==='copy-my-setup'){openInvite(player);return;}if(b.id==='hosted-open'){openHosted();return;}if(b.id==='hosted-create'){await createHosted();return;}if(b.id==='hosted-close'){$('hosted-dialog').close();return;}if(b.dataset.hostedCopy!==undefined){await copyHosted(Number(b.dataset.hostedCopy),Number(b.dataset.player));return;}if(b.id==='invite-player'){openInvite();return;}if(b.id==='copy-invite'){await copyInvite();return;}if(b.id==='close-invite'){$('invite-dialog').close();return;}if(b.id==='close-score'){cancelScoreEditor();return;}if(b.dataset.openScore){openScoreEditor(b.dataset.openScore,b.dataset.date);return;}if(b.dataset.editgame){const id=b.dataset.editgame,n=$('mn-'+id).value.trim(),u=$('mu-'+id).value.trim(),rule=$('mr-'+id).value;if(!n||n.length>80||!httpsURL(u)||u.length>2000){notice('Enter a name and valid HTTPS website.');return}const reset_tz=$('reset-'+id+'-tz').value,reset_time=$('reset-'+id+'-time').value;if(!validReset(reset_tz,reset_time)){notice('Choose a valid daily reset time and zone.');return}mutate('game_edit',{id,name:n,url:u,rule,reset_tz,reset_time});return}if(b.dataset.archivegame){const g=data.games.find(x=>x.id===b.dataset.archivegame);if(g&&confirm((g.archived?'Restore ':'Archive ')+g.name+'? Previous results are kept.'))mutate('game_archive',{id:g.id,archived:!g.archived});return}if(b.dataset.deletegame){const id=b.dataset.deletegame,g=data.games.find(x=>x.id===id);if(g&&!hasScores(id)&&!defaults.some(x=>x.id===id)&&confirm('Permanently delete '+g.name+'?'))mutate('game_delete',{id});return}if(b.dataset.tab){tab=b.dataset.tab;if(tab==='Today'){historical=false;date=day()}render();return}if(b.dataset.dnf){const e=$('s-'+b.dataset.dnf);e.value='DNF';saveDraft(e);e.focus();return}if(b.dataset.save){submit(b.dataset.save,b.dataset.date,$('s-'+b.dataset.save).value);return}switch(b.id){case'newroom':rememberRoom();tab='Setup';render();$('room').value='';$('room').focus();break;case'today':historical=false;date=day();render();break;case'add':{let n=$('gn').value.trim(),u=$('gu').value.trim();if(!n||n.length>80||!httpsURL(u)||u.length>2000){notice('Enter a name and HTTPS URL.');break}const reset_tz=$('new-tz').value,reset_time=$('new-time').value;if(!validReset(reset_tz,reset_time)){notice('Choose a valid daily reset time and zone.');break}mutate('game',{id:crypto.randomUUID(),name:n,url:u,rule:$('gr').value,icon:'🎮',reset_tz,reset_time});break}case'names':mutate('names',[$('n0').value.trim()||'Player 1',$('n1').value.trim()||'Player 2']);break;case'generate':$('room').value=Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join('');break;case'connect':{let u=$('url').value.trim(),a=$('api').value.trim(),r=$('room').value.trim();if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(u)||!a||! /^[a-f0-9]{48}$/.test(r)){notice('Enter project URL, publishable key and 48-character room code.');break}if(busy){notice('Sync in progress; try again.');break}rememberRoom();if(!online())write('dd-local-backup',data);connectionState='connecting';config={url:u,api:a,room:r};write('dd-config',config);player=rooms.find(x=>x.room===r)?.player??0;write('dd-player',player);await sync();break}case'disconnect':generation++;config={};write('dd-config',config);data=read('dd-local-backup',{names:['Player 1','Player 2'],games:defaults,scores:{}});write('dd-data',data);render();break}});
// Refresh immediately on return, but preserve unfinished input and historical views.
function editing(){return tab==='Setup'||!!$('join-dialog')?.open||!!$('hosted-dialog')?.open||!!$('invite-dialog')?.open||!!$('score-dialog')?.open||!!document.querySelector('details[open]')||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);}
let lastDates='';
function refresh(){if(document.visibilityState==='hidden'||busy||editing())return;const dates=[day(),...data.games.map(g=>gameDay(g))].join('|');if(dates!==lastDates||pendingRender){lastDates=dates;render()}if(online()&&!backgroundReading&&Date.now()-lastSyncAt>=25000)sync(true);}
setInterval(refresh,30000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh()});
window.addEventListener('pageshow',refresh);window.addEventListener('focus',refresh);window.addEventListener('online',refresh);
document.addEventListener('input',e=>{if(e.target.matches('[data-score-input]'))saveDraft(e.target)});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-score-input]')){e.preventDefault();submit(e.target.dataset.scoreInput,e.target.dataset.date,e.target.value)}});
 $('score-dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();else drafts.delete($('score-dialog').dataset.draft)});
$('join-dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault();else $('join-link').value=''});
$('hosted-dialog').addEventListener('cancel',e=>{if(busy)e.preventDefault()});
window.addEventListener('hashchange',()=>{acceptInvite()});
async function launch(){document.documentElement.classList.toggle('motion',read('dd-motion',false));render();const joined=await acceptInvite();if(!joined&&online())await sync();}
launch();if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
