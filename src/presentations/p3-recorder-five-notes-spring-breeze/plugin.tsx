import {useContext,useEffect,useRef,useState} from 'react';
import {useParams} from 'react-router-dom';
import {InteractionContext} from '../../components/InteractionContext';
import {ActionContext} from '../../components/ActionContext';
import {deckAsset} from '../registry';
import type {Deck,DeckPlugin,DeckControlsProps} from '../types';
import type {MediaFeedback} from '../../types/teaching';
import {reportMedia} from '../../services/teachingService';
function Slide({deck,index,passive=false}:{deck:Deck;index:number;passive?:boolean}){
 const page=deck.slides[index],command=useContext(ActionContext),{sessionId}=useParams();
 const {state}=useContext(InteractionContext);
 const player=useRef<HTMLAudioElement>(null),seen=useRef('');
 const [blocked,setBlocked]=useState(false);
 const hasAudio=typeof page.demoAudio==='string';
 function feedback(status:MediaFeedback['status'],message:string){if(sessionId&&command)void reportMedia(sessionId,index,{commandId:command.commandId,status,message}).catch(()=>{});}
 async function play(restart=false){const node=player.current;if(!node||passive)return;if(restart)node.currentTime=0;setBlocked(false);try{await node.play();feedback('playing','示範音訊已開始播放。');}catch{setBlocked(true);feedback('blocked','請在投影電腦按播放鍵一次以啟用音訊。');}}
 useEffect(()=>{const node=player.current;setBlocked(false);return()=>{node?.pause();};},[index]);
 useEffect(()=>{
  if(passive||!hasAudio||!command||seen.current===command.commandId)return;
  seen.current=command.commandId;if(Date.now()-command.commandAt>10000)return;
  if(command.action==='demo-play')void play();
  else if(command.action==='demo-restart')void play(true);
  else if(command.action==='demo-pause'){player.current?.pause();feedback('paused','示範音訊已暫停。');}
 },[command,index,hasAudio,passive]);
 return <div className="recorder-five-surface"><img className="recorder-five-art" src={deckAsset(String(page.image),deck.assetBase)} alt={page.title}/>{typeof page.fingeringOverlay==='string'&&state.revealed&&<img className="recorder-five-fingerings" src={deckAsset(page.fingeringOverlay,deck.assetBase)} alt="逐音直笛指法"/>}{hasAudio&&!passive&&<audio key={page.id} ref={player} className="recorder-five-audio" aria-label="春風與小鳥示範音訊" controls preload="metadata" src={deckAsset(String(page.demoAudio),deck.assetBase)} onEnded={()=>feedback('ended','示範音訊已播放完畢。')} onError={()=>feedback('error','示範音訊未能載入，請重新開啟課堂。')}/>} {blocked&&!passive&&<button className="recorder-five-enable" type="button" aria-label="啟用示範音訊" title="播放示範音訊" onClick={()=>void play()}>▶</button>}</div>;
}
function Controls({deck,index,state,disabled,change}:DeckControlsProps){
 if(typeof deck.slides[index].fingeringOverlay!=='string')return null;
 return <section className="card"><h2>指法提示</h2><button type="button" disabled={disabled} aria-pressed={state.revealed} onClick={()=>change({revealed:!state.revealed})}>{state.revealed?'隱藏指法':'顯示指法'}</button></section>;
}
export default {Slide,Controls} satisfies DeckPlugin;
