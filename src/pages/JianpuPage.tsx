import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { getAuth } from 'firebase/auth';
import { doc, onSnapshot, runTransaction, serverTimestamp, setDoc, updateDoc, type Timestamp } from 'firebase/firestore';
import { database } from '../services/firebase';
import { appURL, assetURL } from '../utils/urls';
import './jianpu.css';

type Story = {page:number; phase:'read'|'work'|'review'; scene:'map'|'talk'|'lesson'|'end'; spot:number};
type Room = Story & {owner:string; playing:boolean; ended:boolean; revision:number; updated:Timestamp; created:Timestamp};
const initial:Story = {page:0,phase:'read',scene:'map',spot:0};
const lease = 35000;
const day = 86400000;
const canPlay = (s:Story)=>s.scene==='lesson' && s.page>=9 && s.page<=11;
const validStory = (s:Story)=>Number.isInteger(s.page)&&s.page>=0&&s.page<12&&Number.isInteger(s.spot)&&s.spot>=0&&s.spot<8&&['read','work','review'].includes(s.phase)&&['lesson','talk','end','map'].includes(s.scene);
const timeOf = (stamp?:Timestamp)=>stamp?.toMillis()??0;

const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function roomFor(ticket:string){
 return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ticket)))).slice(0,20);
}
export default function JianpuPage(){
 const {room='',view='',ticket=''}=useParams();
 // Remount when opening another link so no previous room's state is ever displayed.
 return <Classroom key={room+'/'+view+'/'+ticket} room={room} view={view} ticket={ticket}/>;
}
function Classroom({room,view,ticket}:{room:string;view:string;ticket:string}){
 const navigate=useNavigate();
 const [data,setData]=useState<Room|null>(null),[mine,setMine]=useState(false);
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [now,setNow]=useState(Date.now),[showJoin,setShowJoin]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null),inFlight=useRef(false);
 const [projection,setProjection]=useState(false);
 const [deviceTicket]=useState(()=>{try{return localStorage.getItem('jianpu-screen-'+room)||''}catch{return ''}});
 useEffect(()=>{
  if(view==='screen'&&/^[0-9a-f]{40}$/.test(ticket))void roomFor(ticket).then(id=>setProjection(id===room));
 },[room,view,ticket]);
 const valid=/^[a-zA-Z0-9]{20}$/.test(room)&&['teacher','student','screen'].includes(view);
 const teacher=view==='teacher'&&mine;
 const expired=Boolean(data&&now>=timeOf(data.created)+day);
 const ended=Boolean(data?.ended||expired);
 const active=Boolean(data&&confirmed&&!ended&&data.playing&&canPlay(data)&&data.phase==='work'&&now-timeOf(data.updated)<lease);
 const studentUrl=appURL('/jianpu/student/'+room);
 const screenUrl=appURL('/jianpu/screen/'+room+'/'+deviceTicket);
 useEffect(()=>{
  if(!valid)return;
  let closed=false,sequence=0,detach=()=>{};
  function reset(){
   const current=++sequence;detach();detach=()=>{};setConfirmed(false);
   if(!navigator.onLine||(view==='student'&&document.hidden))return;
   void database().then(db=>{
    if(closed||current!==sequence)return;
    detach=onSnapshot(doc(db,'jianpuRooms',room),{includeMetadataChanges:true},snap=>{
     if(closed||current!==sequence)return;
     if(snap.metadata.hasPendingWrites)return;
     if(snap.metadata.fromCache){setConfirmed(false);return}
     if(!snap.exists()){setData(null);setConfirmed(false);setError('找不到這個課堂，請重新掃描老師的 QR code。');return}
     const value=snap.data() as Room;
     setData(value);setMine(value.owner===getAuth().currentUser?.uid);setConfirmed(true);setNow(Date.now());setError('');
    },()=>{setConfirmed(false);setError('無法讀取課堂，請重新連線。')});
   }).catch(()=>{if(!closed&&current===sequence){setError('未能連接課堂，請重新載入。');setConfirmed(false)}});
  }
  const visibility=()=>{if(view==='student')reset()};
  reset();
  const tick=window.setInterval(()=>setNow(Date.now()),1000);
  window.addEventListener('online',reset);window.addEventListener('offline',reset);document.addEventListener('visibilitychange',visibility);
  return()=>{closed=true;sequence++;detach();clearInterval(tick);window.removeEventListener('online',reset);window.removeEventListener('offline',reset);document.removeEventListener('visibilitychange',visibility)};
 },[room,valid,view]);
 useEffect(()=>{
  if(!teacher||!active)return;
  const timer=setInterval(()=>{if(navigator.onLine&&!document.hidden)void database().then(db=>updateDoc(doc(db,'jianpuRooms',room),{updated:serverTimestamp()})).catch(()=>{})},10000);
  return()=>clearInterval(timer);
 },[active,teacher,room]);
 async function create(){
  if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');
  try{
   const db=await database(),secret=hex(crypto.getRandomValues(new Uint8Array(20)));
   const ref=doc(db,'jianpuRooms',await roomFor(secret));
   localStorage.setItem('jianpu-screen-'+ref.id,secret);
   await setDoc(ref,{...initial,owner:getAuth().currentUser!.uid,playing:false,ended:false,revision:0,created:serverTimestamp(),updated:serverTimestamp()});
   navigate('/jianpu/teacher/'+ref.id);
  }catch{setError('未能建立課堂，請檢查網絡後再試。')}
  finally{inFlight.current=false;setBusy(false)}
 }
 const write=useCallback(async(patch:Partial<Story & {playing:boolean;ended:boolean}>,revision:number)=>{
  if(!teacher||!confirmed||ended||inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');
  try{
   const db=await database(),ref=doc(db,'jianpuRooms',room);
   await runTransaction(db,async tx=>{
    const snap=await tx.get(ref),old=snap.data() as Room|undefined;
    if(!old||old.ended||old.revision!==revision)throw Error('stale');
    tx.update(ref,{...patch,revision:revision+1,updated:serverTimestamp()});
   });
  }catch{setError('未能同步這個操作。請查看學生鎖定狀態後再試。')}
  finally{inFlight.current=false;setBusy(false)}
 },[teacher,confirmed,ended,room]);
 const latest=useRef(data);latest.current=data;
 const send=useCallback(()=>{
  const state=latest.current;
  if(state)frame.current?.contentWindow?.postMessage({type:'jianpu-state',page:state.page,phase:state.phase,spot:state.spot,scene:state.scene,revision:state.revision,playing:state.playing},location.origin);
 },[]);
 useEffect(()=>{
  function message(e:MessageEvent){
   if(e.origin!==location.origin||e.source!==frame.current?.contentWindow)return;
   const msg=e.data;if(msg?.type==='jianpu-ready'){send();return}
   if(msg?.type==='jianpu-move'&&validStory(msg)&&teacher){
    void write({page:msg.page,spot:msg.spot,phase:msg.phase,scene:msg.scene,playing:false},msg.revision);
   }
  }
  window.addEventListener('message',message);return()=>window.removeEventListener('message',message);
 },[send,teacher,write]);
 useEffect(()=>{send()},[data?.revision,send]);
 const note=(title:string,detail:string)=><main className="jp-wait"><div><small>小五音樂 · 古譜尋聲</small><h1>{title}</h1><p>{detail}</p></div></main>;
 if(!room)return <main className="shell start"><p className="eyebrow">小五音樂 · 數字簡譜</p><h1>古譜尋聲</h1><p>用這部裝置帶領故事。投影機顯示教材，學生掃碼後等候你開放箏鍵。</p><button className="primary" disabled={busy} onClick={create}>{busy?'正在建立…':'建立 RPG 課堂'}</button>{error&&<p role="alert">{error}</p>}</main>;
 if(!valid)return note('課堂連結無效','請重新掃描課堂 QR code。');
 if(view==='screen'&&!projection)return note('請使用專用投影連結','老師可在控制頁開啟投影。');
 if(ended)return note('課堂已結束','謝謝各位小樂師。');
 if(!confirmed||!data)return note(view==='student'?'箏鍵已鎖定':'正在連接課堂',error||'正在等待課堂連線。');
 if(view==='teacher'&&!mine)return note('教師控制頁','請使用建立此課堂的裝置和瀏覽器。');
 if(view==='student'&&!active)return note('箏鍵已鎖定','請放下 iPad，望向老師。開放試奏時，箏鍵會自動出現。');
 return <div className="jp-shell">
 {teacher&&<header className="jp-bar"><strong>古譜尋聲</strong><span role="status">{active?'學生正在試奏':'學生箏鍵已鎖定'}</span>
 <button className="primary" disabled={busy||(!active&&!canPlay(data))} title="到合奏亭的演奏頁可開放箏鍵" onClick={()=>void write(active?{playing:false}:{playing:true,phase:'work'},data.revision)}>{active?'鎖定學生 iPad':'開放學生試奏'}</button>
 <button onClick={()=>setShowJoin(!showJoin)} aria-expanded={showJoin}>學生加入</button><a href={screenUrl} target="_blank" rel="noreferrer">開啟投影</a>
 <button disabled={busy} onClick={()=>{if(window.confirm('結束這個課堂並收回所有箏鍵？'))void write({playing:false,ended:true},data.revision)}}>結束課堂</button></header>}
 {teacher&&showJoin&&<aside className="jp-join"><QRCodeSVG value={studentUrl} size={158} marginSize={3}/><div><strong>學生用 iPad 掃描加入</strong><p><a href={studentUrl} target="_blank" rel="noreferrer">學生連結</a></p><p><a href={screenUrl} target="_blank" rel="noreferrer">投影連結</a> · 可複製到課室電腦</p></div></aside>}
 {teacher&&error&&<p role="alert">{error}</p>}
 <iframe ref={frame} title={view==='student'?'箏的試奏鍵盤':'古譜尋聲課堂'} onLoad={send} src={assetURL('/media/p5-jianpu/lesson.html')+'?view='+view+'&room='+room}/>
 </div>;
}
