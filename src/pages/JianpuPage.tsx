import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { getAuth } from 'firebase/auth';
import { doc, onSnapshot, runTransaction, serverTimestamp, type Timestamp } from 'firebase/firestore';
import { database } from '../services/firebase';
import { jianpuId, jianpuRoomFor, joinJianpuTeacher } from '../services/jianpuSession';
import { appURL, assetURL } from '../utils/urls';
import './jianpu.css';

type Story = {page:number; phase:'read'|'work'|'review'; scene:'map'|'talk'|'lesson'|'end'; spot:number; turn?:0|1};
type Example = {kind:string; at:number};
type Room = Story & {owner:string; practicePage?:number; ensembleAt?:number|null; example?:Example|null; playing:boolean; ended:boolean; revision:number; updated:Timestamp; created:Timestamp};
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

export default function JianpuPage(){
 const {room='',view='',ticket=''}=useParams();
 if(!room)return <Navigate to={'/start?lesson='+jianpuId} replace/>;
 // Remount when opening another link so no previous room's state is ever displayed.
 return <Classroom key={room+'/'+view+'/'+ticket} room={room} view={view} ticket={ticket}/>;
}
function Classroom({room,view,ticket}:{room:string;view:string;ticket:string}){
 const [data,setData]=useState<Room|null>(null),[mine,setMine]=useState(false);
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [now,setNow]=useState(Date.now),[showJoin,setShowJoin]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null),inFlight=useRef(false);
 const [projection,setProjection]=useState(false);
 const [deviceTicket,setDeviceTicket]=useState(()=>{try{return localStorage.getItem('jianpu-screen-'+room)||''}catch{return ''}});
 useEffect(()=>{
  if(view==='screen'&&/^[0-9a-f]{40}$/.test(ticket))void jianpuRoomFor(ticket).then(id=>setProjection(id===room));
 },[room,view,ticket]);
 const valid=/^[a-zA-Z0-9]{20}$/.test(room)&&['teacher','student','screen'].includes(view);
 const teacher=view==='teacher'&&mine;
 const expired=Boolean(data&&now>=timeOf(data.created)+day);
 const active=Boolean(data?.playing&&confirmed&&!expired);
 const studentUrl=appURL('/jianpu/student/'+room);
 const screenUrl=appURL('/jianpu/screen/'+room+'/'+deviceTicket);
 useEffect(()=>{
  if(!valid)return;
  let closed=false,sequence=0,detach=()=>{};
  function reset(){
   const current=++sequence;detach();detach=()=>{};setConfirmed(false);
   if(!navigator.onLine||(view==='student'&&document.hidden))return;
   void database().then(async db=>{
    let paired=false;
    if(view==='teacher'){
     paired=await joinJianpuTeacher(room,ticket).catch(()=>false);
     if(closed||current!==sequence)return;
     try { setDeviceTicket(localStorage.getItem('jianpu-screen-'+room)||''); } catch {}
    }
    if(closed||current!==sequence)return;
    detach=onSnapshot(doc(db,'jianpuRooms',room),{includeMetadataChanges:true},snap=>{
     if(closed||current!==sequence)return;
     if(snap.metadata.hasPendingWrites)return;
     if(snap.metadata.fromCache){setConfirmed(false);return}
     if(!snap.exists()){setData(null);setConfirmed(false);setError('找不到這個課堂，請重新掃描老師的 QR code。');return}
     const value=snap.data() as Room;
     setData(value);setMine(value.owner===getAuth().currentUser?.uid||paired);setConfirmed(true);setNow(Date.now());setError('');
    },()=>{setConfirmed(false);setError('無法讀取課堂，請重新連線。')});
   }).catch(()=>{if(!closed&&current===sequence){setError('未能連接課堂，請重新載入。');setConfirmed(false)}});
  }
  const visibility=()=>{if(view==='student')reset()};
  reset();
  const tick=window.setInterval(()=>setNow(Date.now()),1000);
  window.addEventListener('online',reset);window.addEventListener('offline',reset);document.addEventListener('visibilitychange',visibility);
  return()=>{closed=true;sequence++;detach();clearInterval(tick);window.removeEventListener('online',reset);window.removeEventListener('offline',reset);document.removeEventListener('visibilitychange',visibility)};
 },[room,valid,view,ticket]);
 const write=useCallback(async(patch:Partial<Pick<Room,'page'|'phase'|'scene'|'spot'|'turn'|'playing'|'ended'|'practicePage'|'ensembleAt'|'example'>>,revision:number)=>{
  if(!teacher||!confirmed||expired||inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');
  try{
   const db=await database(),ref=doc(db,'jianpuRooms',room);
   await runTransaction(db,async tx=>{
    const snap=await tx.get(ref),old=snap.data() as Room|undefined;
    if(!old||old.revision!==revision)throw Error('stale');
    tx.update(ref,{...patch,revision:revision+1,updated:serverTimestamp()});
   });
  }catch{setError('未能同步這個操作。請查看學生鎖定狀態後再試。')}
  finally{inFlight.current=false;setBusy(false)}
 },[teacher,confirmed,expired,room]);
 const latest=useRef(data);latest.current=data;
 const send=useCallback(()=>{
  const state=latest.current;
  if(!state)return;
  const story=view==='student'
   ? {page:state.practicePage??(canPlay(state)?state.page:11),phase:'work',spot:7,scene:'lesson'}
   : {page:state.page,phase:state.phase,spot:state.spot,scene:state.scene,turn:state.turn??0};
  frame.current?.contentWindow?.postMessage({type:'jianpu-state',...story,revision:state.revision,playing:state.playing,ensembleAt:state.ensembleAt??0,example:view==='student'?null:state.example??null},location.origin);
 },[view]);
 useEffect(()=>{
  function message(e:MessageEvent){
   if(e.origin!==location.origin||e.source!==frame.current?.contentWindow)return;
   const msg=e.data;if(msg?.type==='jianpu-ready'){send();return}
   const state=latest.current;
   if(msg?.type==='jianpu-example'&&teacher&&state&&!state.ended&&typeof msg.playing==='boolean'&&canDemonstrate(state,msg.kind)){
    void write(msg.playing?{example:{kind:msg.kind,at:Date.now()+1500},ensembleAt:null}:{example:null},msg.revision);
   }
   if(msg?.type==='jianpu-ensemble'&&teacher&&typeof msg.playing==='boolean'){
    if(state&&state.page===11&&state.phase==='work'&&state.scene==='lesson'&&!state.ended){
     void write({ensembleAt:msg.playing?Date.now()+2000:null,example:null},msg.revision);
    }
   }
   if(msg?.type==='jianpu-move'&&validStory(msg)&&teacher&&!latest.current?.ended){
    void write({page:msg.page,spot:msg.spot,phase:msg.phase,scene:msg.scene,turn:msg.turn??0,example:null,...(canPlay(msg)?{practicePage:msg.page}:{})},msg.revision);
   }
  }
  window.addEventListener('message',message);return()=>window.removeEventListener('message',message);
 },[send,teacher,write]);
 useEffect(()=>{send()},[data?.revision,send]);
 const note=(title:string,detail:string)=><main className="jp-wait"><div><small>小五音樂 · 古譜尋聲</small><h1>{title}</h1><p>{detail}</p></div></main>;
 if(!valid)return note('課堂連結無效','請重新掃描課堂 QR code。');
 if(view==='screen'&&!projection)return note('請使用專用投影連結','老師可在控制頁開啟投影。');
 if(expired)return note('課堂連結已到期','請向老師取得新的課堂連結。');
 if(!confirmed||!data)return note('正在連接課堂',error||'正在取得老師最新的課堂設定。');
 if(view==='teacher'&&!mine)return note('教師控制頁','請掃描建立課堂頁上的教師 QR code。已配對的教師 iPad 可直接開啟控制頁。');
 if(view==='screen'&&data.ended)return note('故事已結束','謝謝各位小樂師。');
 if(view==='student'&&!active)return note('箏鍵已鎖定','請放下 iPad，望向老師。開放試奏時，箏鍵會自動出現。');
 return <div className="jp-shell">
 {teacher&&<header className="jp-bar"><strong>古譜尋聲</strong><span role="status">{active?'學生正在試奏':'學生箏鍵已鎖定'}</span>
 <button className="primary" disabled={busy} onClick={()=>void write(active?{playing:false}:{playing:true,practicePage:canPlay(data)?data.page:data.practicePage??11},data.revision)}>{active?'鎖定學生 iPad':'開放學生試奏'}</button>
 <button onClick={()=>setShowJoin(!showJoin)} aria-expanded={showJoin}>學生加入</button>{deviceTicket&&<a href={screenUrl} target="_blank" rel="noreferrer">開啟投影</a>}
 <button disabled={busy||data.ended} onClick={()=>{if(window.confirm('結束故事投影？學生箏鍵維持目前狀態。'))void write({ended:true},data.revision)}}>結束故事</button></header>}
 {teacher&&showJoin&&<aside className="jp-join"><QRCodeSVG value={studentUrl} size={158} marginSize={3}/><div><strong>學生用 iPad 掃描加入</strong><p><a href={studentUrl} target="_blank" rel="noreferrer">學生連結</a></p>{deviceTicket&&<p><a href={screenUrl} target="_blank" rel="noreferrer">投影連結</a> · 可複製到課室電腦</p>}</div></aside>}
 {teacher&&error&&<p role="alert">{error}</p>}
 {teacher&&data.ended?note('故事已結束','你仍可在上方開放或鎖定學生箏鍵。'):<iframe ref={frame} title={view==='student'?'箏的試奏鍵盤':'古譜尋聲課堂'} onLoad={send} src={assetURL('/media/p5-jianpu/lesson.html')+'?view='+view+'&room='+room}/>}
 </div>;
}
