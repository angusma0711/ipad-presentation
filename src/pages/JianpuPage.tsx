import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { getAuth } from 'firebase/auth';
import { doc, onSnapshot, runTransaction, serverTimestamp, type Timestamp } from 'firebase/firestore';
import { FullscreenButton } from '../components/FullscreenButton';
import { database } from '../services/firebase';
import { jianpuId, jianpuRoomFor, joinJianpuTeacher } from '../services/jianpuSession';
import { appURL, assetURL } from '../utils/urls';
import './jianpu.css';

type Story = {page:number; phase:'read'|'work'|'review'; scene:'map'|'talk'|'lesson'|'end'; spot:number; turn?:0|1};
type Example = {kind:string; at:number};
type Room = Story & {owner:string; practicePage?:number; ensembleAt?:number|null; example?:Example|null; playing:boolean; ended:boolean; revision:number; updated:Timestamp; created:Timestamp};
type RoomUpdate = Partial<Story & Pick<Room,'practicePage'|'ensembleAt'|'example'|'playing'|'ended'>>;
type TeacherAction = (current:Room) => RoomUpdate | undefined;
const day = 86400000;
const canPlay = (s:Story)=>s.scene==='lesson' && s.page>=9 && s.page<=11;
function canDemonstrate(story:Story,kind:string){
 if(story.scene!=='lesson'||story.page<3)return false;
 if(story.phase==='read')return kind==='book-hear';
 if(story.phase==='review')return kind==='answer-hear';
 if(story.page<6)return ['pitch-reference','pitch-compare'].includes(kind);
 if(story.page<9)return kind==='rhythm-model';
 return kind==='phrase-reference'||kind===(story.page===11?'ensemble-demo':'phrase-model');
}
const validStory = (s:Story)=>Number.isInteger(s.page)&&s.page>=0&&s.page<12&&Number.isInteger(s.spot)&&s.spot>=0&&s.spot<8&&['read','work','review'].includes(s.phase)&&['lesson','talk','end','map'].includes(s.scene)&&(s.turn===undefined||s.turn===0||(s.turn===1&&s.scene==='lesson'&&s.phase!=='work'));
const timeOf = (stamp?:Timestamp)=>stamp?.toMillis()??0;
const samePosition = (a:Story,b:Story)=>a.page===b.page&&a.phase===b.phase&&a.scene===b.scene&&a.spot===b.spot;
const readingPage = (page:number):Story=>({page,phase:'read',scene:'lesson',spot:2*Math.floor(page/3)+1});
const endsCheckpoint = (page:number)=>page%3===2;
const teachingPhases = [['read','講解'],['work','課堂練習'],['review','一起核對']] as const;
function moveTo(current:Room,destination:Story):RoomUpdate|undefined {
 if(current.ended||(samePosition(current,destination)&&(current.turn??0)===(destination.turn??0)))return;
 const {page,phase,scene,spot,turn=0}=destination;
 return {page,phase,scene,spot,turn,example:null,...(canPlay(destination)?{practicePage:page}:{})};
}
function stepBy(current:Room,direction:1|-1) {
 if(current.scene!=='lesson')return;
 if(direction===1&&endsCheckpoint(current.page)){
  return moveTo(current,{...readingPage(current.page),scene:'map',phase:'review'});
 }
 const page=current.page+direction;
 if(page<0)return;
 return moveTo(current,readingPage(page));
}
function checkpointAction(current:Room,action:'speak'|'enter'|'map'|'finish') {
 if(action==='map'){
  if(current.scene!=='map')return moveTo(current,{...readingPage(current.page),scene:'map',spot:current.spot});
  return;
 }
 if(action==='finish'){
  if(current.scene==='map'&&current.page===11&&current.phase==='review'){
   return moveTo(current,{...readingPage(11),phase:'review',scene:'end'});
  }
  return;
 }
 if(action==='enter'){
  if(current.scene==='talk')return moveTo(current,readingPage(current.page));
  return;
 }
 if(current.scene!=='map'||current.spot%2!==1)return;
 const checkpoint=(current.spot-1)/2;
 const resume=current.phase!=='review'&&Math.floor(current.page/3)===checkpoint;
 const page=resume?current.page:checkpoint*3;
 return moveTo(current,{...readingPage(page),scene:'talk'});
}

export default function JianpuPage(){
 const {room='',view='',ticket=''}=useParams();
 if(!room)return <Navigate to={'/start?lesson='+jianpuId} replace/>;
 if(view==='teacher')return <LegacyProjection room={room} ticket={ticket}/>;
 // Remount when opening another link so no previous room's state is ever displayed.
 return <Classroom key={room+'/'+view+'/'+ticket} room={room} view={view} ticket={ticket}/>;
}
function LegacyProjection({room,ticket}:{room:string;ticket:string}) {
 const [screen,setScreen]=useState('');
 const [unavailable,setUnavailable]=useState(false);
 useEffect(()=>{
  let stopped=false;
  void (ticket?joinJianpuTeacher(room,ticket):Promise.resolve(true)).then(paired=>{
   const link=paired?localStorage.getItem('jianpu-screen-'+room):null;
   if(!stopped&&link)setScreen('/jianpu/screen/'+room+'/'+link);
   else if(!stopped)setUnavailable(true);
  }).catch(()=>{if(!stopped)setUnavailable(true)});
  return()=>{stopped=true};
 },[room,ticket]);
 if(screen)return <Navigate to={screen} replace/>;
 return <main className="jp-wait"><div><h1>{unavailable?'請從投影電腦開啟課堂':'正在開啟投影'}</h1>
  {unavailable&&<a href={appURL('/start?lesson='+jianpuId)}>返回 I-board</a>}
 </div></main>;
}
function Classroom({room,view,ticket}:{room:string;view:string;ticket:string}){
 const [data,setData]=useState<Room|null>(null),[mine,setMine]=useState(false);
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false);
 const [connectionError,setConnectionError]=useState(''),[commandError,setCommandError]=useState('');
 const [now,setNow]=useState(Date.now),[showJoin,setShowJoin]=useState(false);
 const [pageTitles,setPageTitles]=useState<string[]>([]);
 const frame=useRef<HTMLIFrameElement>(null);
 const menu=useRef<HTMLDetailsElement>(null);
 const latest=useRef<Room|null>(null);
 const connection=useRef({ready:false,generation:0});
 const commands=useRef<Promise<void>>(Promise.resolve());
 const pendingCount=useRef(0);
 const [projection,setProjection]=useState(false);
 useEffect(()=>{
  if(view==='screen'&&/^[0-9a-f]{40}$/.test(ticket))void jianpuRoomFor(ticket).then(id=>setProjection(id===room));
 },[room,view,ticket]);
 const valid=/^[a-zA-Z0-9]{20}$/.test(room)&&['student','screen'].includes(view);
 const teacher=view==='screen'&&projection&&mine;
 const expired=Boolean(data&&now>=timeOf(data.created)+day);
 const active=Boolean(data?.playing&&!expired);
 const studentUrl=appURL('/jianpu/student/'+room);
 useEffect(()=>{
  if(!valid)return;
  let sequence=0,retry=1000,retryTimer=0,hiddenAt=0,verifiedTeacher='';
  let detach=()=>{};
  function connected(ready:boolean) {
   if(!ready&&connection.current.ready)connection.current.generation++;
   connection.current.ready=ready;
   setConfirmed(ready);
  }
  function reconnect(message:string,current:number) {
   if(current!==sequence)return;
   connected(false);setConnectionError(message);
   retryTimer=window.setTimeout(subscribe,retry);
   retry=Math.min(retry*2,15000);
  }
  function subscribe(){
   const current=++sequence;
   window.clearTimeout(retryTimer);
   detach();detach=()=>{};
   connected(false);
   if(!navigator.onLine||(view==='student'&&document.hidden))return;
   void database().then(async db=>{
    const uid=getAuth().currentUser?.uid;
    let paired=Boolean(uid&&uid===verifiedTeacher);
    let usedOldTeacherLink=false;
    try { usedOldTeacherLink=view==='screen'&&localStorage.getItem('jianpu-screen-'+room)===ticket; } catch {}
    if(usedOldTeacherLink&&!paired){
     paired=await joinJianpuTeacher(room,'').catch(error=>{
      if(['unavailable','deadline-exceeded','aborted'].includes(error?.code))throw error;
      return false;
     });
     if(current!==sequence)return;
     if(paired&&uid)verifiedTeacher=uid;
    }
    if(current!==sequence)return;
    detach=onSnapshot(doc(db,'jianpuRooms',room),{includeMetadataChanges:true},snap=>{
     if(current!==sequence)return;
     if(snap.metadata.hasPendingWrites)return;
     if(snap.metadata.fromCache||!navigator.onLine){connected(false);return}
     if(!snap.exists()){
      latest.current=null;setData(null);connected(false);
      setConnectionError('找不到這個課堂，請重新掃描老師的 QR code。');return;
     }
     const value=snap.data() as Room;
     if(latest.current&&value.revision<latest.current.revision)return;
     latest.current=value;
     retry=1000;setData(value);setMine(value.owner===getAuth().currentUser?.uid||paired);
     connected(true);setNow(Date.now());setConnectionError('');
    },()=>reconnect('未能讀取課堂，正在重新連線。',current));
   }).catch(()=>reconnect('未能連接課堂，正在重試。',current));
  }
  const offline=()=>{
   connected(false);
   if(view==='student')subscribe();
  };
  const visibility=()=>{
   if(document.hidden)hiddenAt=Date.now();
   if(view==='student'||(!document.hidden&&(!connection.current.ready||Date.now()-hiddenAt>10000)))subscribe();
  }
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)subscribe()};
  subscribe();
  const tick=window.setInterval(()=>setNow(Date.now()),1000);
  window.addEventListener('online',subscribe);window.addEventListener('offline',offline);
  window.addEventListener('pageshow',restore);document.addEventListener('visibilitychange',visibility);
  return()=>{
   sequence++;connection.current.ready=false;connection.current.generation++;
   detach();clearInterval(tick);clearTimeout(retryTimer);
   window.removeEventListener('online',subscribe);window.removeEventListener('offline',offline);
   window.removeEventListener('pageshow',restore);document.removeEventListener('visibilitychange',visibility);
  };
 },[room,valid,view,ticket]);
 const write=useCallback((action:TeacherAction)=>{
  if(!teacher||expired||!connection.current.ready)return;
  const {generation}=connection.current;
  const canSend=()=>connection.current.ready&&connection.current.generation===generation;
  pendingCount.current++;setBusy(true);setCommandError('');
  // Subsequent taps use the last committed slide even if its snapshot is still on the way.
  commands.current=commands.current.then(async()=>{
   if(!canSend())return;
   const db=await database(),ref=doc(db,'jianpuRooms',room);
   await runTransaction(db,async tx=>{
    const snap=await tx.get(ref),current=snap.data() as Room|undefined;
    if(!canSend()||!current)return;
    const next=action(current);
    if(next)tx.update(ref,{...next,revision:current.revision+1,updated:serverTimestamp()});
   });
  }).catch(()=>{
   if(canSend())setCommandError('這個操作未能同步。請再試一次。');
  }).finally(()=>{
   pendingCount.current--;
   if(!pendingCount.current)setBusy(false);
  });
 },[teacher,expired,room]);
 const send=useCallback(()=>{
  const state=latest.current;
  if(!state)return;
  const story=view==='student'
   ? {page:state.practicePage??(canPlay(state)?state.page:11),phase:'work',spot:7,scene:'lesson'}
   : {page:state.page,phase:state.phase,spot:state.spot,scene:state.scene,turn:state.turn??0};
  frame.current?.contentWindow?.postMessage({type:'jianpu-state',...story,revision:state.revision,connected:connection.current.ready,playing:state.playing,ensembleAt:state.ensembleAt??0,example:view==='student'?null:state.example??null},location.origin);
 },[view]);
 useEffect(()=>{
  function message(e:MessageEvent){
   if(e.origin!==location.origin||e.source!==frame.current?.contentWindow)return;
   const msg=e.data;
   if(msg?.type==='jianpu-ready'){
    if(teacher&&Array.isArray(msg.titles)&&msg.titles.length===12&&msg.titles.every((title:unknown)=>typeof title==='string'))setPageTitles(msg.titles);
    send();return;
   }
   if(!teacher)return;
   if(msg?.type==='jianpu-close-menu'&&menu.current?.open)menu.current.open=false;
   if(msg?.type==='jianpu-move'&&validStory(msg))write(current=>moveTo(current,msg));
   if(msg?.type==='jianpu-step'&&(msg.direction===1||msg.direction===-1))write(current=>stepBy(current,msg.direction));
   if(msg?.type==='jianpu-checkpoint'&&['speak','enter','map','finish'].includes(msg.action))write(current=>checkpointAction(current,msg.action));
   if((msg?.type==='jianpu-example'||msg?.type==='jianpu-ensemble')&&typeof msg.playing==='boolean'){
    const visible=msg.story??(latest.current?.revision===msg.revision?latest.current:null);
    if(!visible||!validStory(visible))return;
    write(current=>{
     if(current.ended||!samePosition(current,visible))return;
     if(msg.type==='jianpu-example'&&canDemonstrate(current,msg.kind)){
      return msg.playing?{example:{kind:msg.kind,at:Date.now()+1500},ensembleAt:null}:{example:null};
     }
     if(msg.type==='jianpu-ensemble'&&current.page===11&&current.phase==='work'&&current.scene==='lesson'){
      return {ensembleAt:msg.playing?Date.now()+2000:null,example:null};
     }
    });
   }
  }
  window.addEventListener('message',message);return()=>window.removeEventListener('message',message);
 },[send,teacher,write]);
 useEffect(()=>{send()},[data?.revision,confirmed,send]);
 const note=(title:string,detail:string)=><main className="jp-wait"><div><small>小五音樂 · 古譜尋聲</small><h1>{title}</h1><p>{detail}</p></div></main>;
 if(!valid)return note('課堂連結無效','請重新掃描課堂 QR code。');
 if(view==='screen'&&!projection)return note('請使用專用投影連結','在投影電腦的 I-board 開啟課堂。');
 if(expired)return note('課堂連結已到期','請向老師取得新的課堂連結。');
 if(!data)return note('正在連接課堂',connectionError||'正在取得老師最新的課堂設定。');
 if(view==='screen'&&!teacher&&data.ended)return note('故事已結束','謝謝各位小樂師。');
 if(view==='student'&&(!confirmed||!active))return note('箏鍵已鎖定','請放下 iPad，望向老師。開放試奏時，箏鍵會自動出現。');
 return <div className="jp-shell">
 {teacher&&<details ref={menu} className="jp-menu" onKeyDown={event=>{
  if(event.key==='Escape'&&menu.current?.open){
   menu.current.open=false;menu.current.querySelector('summary')?.focus();
  }
 }}>
  <summary>教師選單</summary>
  <div className="jp-menu-panel">
   {!data.ended&&<>
    <label>教材頁
     <select value={data.scene==='lesson'?data.page:''} disabled={!confirmed||!pageTitles.length} onChange={event=>{
      const page=Number(event.currentTarget.value);
      write(current=>moveTo(current,readingPage(page)));
     }}>
      <option value="" disabled>選擇教材頁</option>
      {pageTitles.map((title,index)=><option key={index} value={index}>{index+1}　{title}</option>)}
     </select>
    </label>
    {data.scene==='lesson'&&<>
     <div className="jp-menu-row">
      <button type="button" disabled={!confirmed} onClick={()=>write(current=>checkpointAction(current,'map'))}>返回地圖</button>
      <button type="button" disabled={!confirmed||data.page===0} onClick={()=>write(current=>stepBy(current,-1))}>上一頁</button>
      <button type="button" disabled={!confirmed} onClick={()=>write(current=>stepBy(current,1))}>{endsCheckpoint(data.page)?'完成關卡':'下一頁'}</button>
     </div>
     <div className="jp-menu-row" aria-label="教學模式" role="group">
      {teachingPhases.map(([phase,label])=><button key={phase} type="button" disabled={!confirmed} aria-pressed={data.phase===phase}
       onClick={()=>write(current=>current.scene==='lesson'?moveTo(current,{...readingPage(current.page),phase}):undefined)}>{label}</button>)}
     </div>
    </>}
   </>}
   <p className="jp-menu-status" role="status">{active?'學生箏鍵已開放':'學生箏鍵已鎖定'}</p>
   <div className="jp-menu-row">
    <button type="button" className="primary" disabled={busy||!confirmed} onClick={()=>write(current=>active?{playing:false}:{playing:true,practicePage:canPlay(current)?current.page:current.practicePage??11})}>{active?'鎖定學生 iPad':'開放學生試奏'}</button>
    <button type="button" onClick={()=>setShowJoin(!showJoin)} aria-expanded={showJoin}>學生 QR code</button>
   </div>
   <FullscreenButton/>
   {showJoin&&<div className="jp-join"><QRCodeSVG value={studentUrl} title="學生 iPad QR code" size={160} marginSize={3}/>
    <a href={studentUrl} target="_blank" rel="noreferrer">開啟學生試奏頁</a></div>}
   {!data.ended&&<button type="button" className="jp-end" disabled={busy||!confirmed} onClick={()=>{
    if(window.confirm('結束故事投影？學生箏鍵維持目前狀態。'))write(current=>current.ended?undefined:{ended:true});
   }}>結束故事</button>}
  </div>
 </details>}
 {(!confirmed||teacher&&commandError)&&<p className="jp-connection" role="status">
  {!confirmed?'投影重新連線中，保留目前頁面。':commandError}
 </p>}
 {teacher&&data.ended?note('故事已結束','你仍可在教師選單開放或鎖定學生箏鍵。'):<iframe ref={frame} title={view==='student'?'箏的試奏鍵盤':'古譜尋聲課堂'} onLoad={send} src={assetURL('/media/p5-jianpu/lesson.html')+'?view='+(teacher?'presenter':view)+'&room='+room+'&v=6'}/>}
 </div>;
}
