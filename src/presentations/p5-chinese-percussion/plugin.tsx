import {AssessmentSlide,answerCount} from './Assessment';
import './assessment.css';
import {useContext,useEffect,useRef,useState,type CSSProperties} from 'react';
import {InteractionContext} from '../../components/InteractionContext';
import {MediaPlayer} from '../../components/MediaPlayer';
import {initialInteraction,type LessonInteraction} from '../../types/interaction';
import type {MediaConfig} from '../../types/teaching';
import {assetURL} from '../../utils/urls';
import type {Deck,DeckPlugin,DeckControlsProps} from '../types';
type Track={id:string;name:string;material:string;method:string;hint:string;sample:string|null;sampleLabel:string|null;source:string;sourceTitle:string;author:string;license:string;licenseURL:string|null};
type Page={kind:string;body:string;page?:number;track?:string;reviewId?:string};
function marked(s:LessonInteraction,i:number){return i<3?s.timbreSelections.includes(i):s.revealed;}
function mark(s:LessonInteraction,i:number):Partial<LessonInteraction>{return i<3?{timbreSelections:marked(s,i)?s.timbreSelections.filter(n=>n!==i):[...s.timbreSelections,i]}:{revealed:!s.revealed};}
const answerFlags=['revealed','choice','timbre','revisionRevealed'] as const;
function answerShown(s:LessonInteraction,i:number){return i<3?s.timbreSelections.includes(i):s[answerFlags[i-3]];}
function answerToggle(s:LessonInteraction,i:number):Partial<LessonInteraction>{return i<3?{timbreSelections:answerShown(s,i)?s.timbreSelections.filter(n=>n!==i):[...s.timbreSelections,i]}:{[answerFlags[i-3]]:!answerShown(s,i)};}
function Photo({deck,id,alt}:{deck:Deck;id:string;alt:string}){return <img src={assetURL(deck.assetBase+id+'.jpg')} alt={alt} draggable={false}/>;}
function Slide({deck,index,preview=false}:{deck:Deck;index:number;preview?:boolean}){
 const page=deck.slides[index] as unknown as Page;const tracks=deck.data.tracks as Track[];const track=tracks.find(t=>t.id===page.track);
 const {state,change,playMedia}=useContext(InteractionContext);const host=useRef<HTMLDivElement>(null);const [scale,setScale]=useState(1);const [localMedia,setLocalMedia]=useState<MediaConfig|null>(null);
 useEffect(()=>{const el=host.current;if(!el)return;const observer=new ResizeObserver(()=>setScale(Math.min(el.clientWidth/1600,el.clientHeight/900)));observer.observe(el);return()=>observer.disconnect();},[]);
 useEffect(()=>{setLocalMedia(null);},[index]);
 function sample(){const media=deck.slides[index].media.find(m=>m.kind==='audio');if(!media||preview)return;if(playMedia){playMedia(media);return;}setLocalMedia({...media,action:'restart',commandId:crypto.randomUUID(),commandAt:Date.now()});}
 const src=(name:string)=>assetURL(deck.assetBase+name);
 const list=page.kind==='summary'?tracks:tracks.slice(0,4);
 return <div className="pc-host" ref={host}><section className={'pc-stage pc-'+page.kind} style={{transform:`translate(-50%,-50%) scale(${scale})`} as CSSProperties}>
 {page.kind==='assessment'?<><AssessmentSlide id={page.reviewId!} reveals={Array.from({length:answerCount(page.reviewId!)},(_,i)=>answerShown(state,i))}/>{['a1','a2','a4'].includes(page.reviewId??'')&&<button className="ass-recording" disabled={preview} onClick={sample}>▶ 播放錄音</button>}</>:page.kind==='cover'?<><img className="pc-cover-photo" src={src('cover.jpg')} alt="真實中國鼓演奏照片"/><div className="pc-cover-shade"/><div className="pc-cover-copy"><span className="pc-eyebrow">五年級音樂　｜　課本 P.22–23</span><h1>中國<br/>打擊樂器</h1><p>{page.body}</p><span className="pc-cover-pill">《鴨子拌嘴》</span></div><span className="pc-cover-credit">Photo: Garry Knight · CC BY 2.0</span></>:
 <><header className="pc-header"><p className="pc-eyebrow">{page.page?`課本 P.${page.page}`:'中國打擊樂器'}</p><h1>{deck.slides[index].title}</h1><span className="pc-flourish" aria-hidden="true">♪</span></header>
 {page.body&&page.kind!=='instrument'&&<p className="pc-question">{page.body}</p>}
 {(page.kind==='overview'||page.kind==='listen'||page.kind==='summary')&&<div className={'pc-grid '+(page.kind==='summary'?'five':'')}>{list.map((t,i)=>{const content=<><div className="pc-photo"><Photo deck={deck} id={t.id} alt={t.name+'課本實物照片'}/></div><div className="pc-card-label"><span>{String(i+1).padStart(2,'0')}</span><strong>{t.name}</strong></div></>;return page.kind==='listen'?<button key={t.id} className={'pc-card pc-card-'+t.id+(marked(state,i)?' selected':'')} aria-pressed={marked(state,i)} aria-label={'圈選'+t.name} disabled={!change} onClick={()=>change?.(mark(state,i))}>{content}{marked(state,i)&&<span className="pc-selected-label">已圈選</span>}</button>:<figure key={t.id} className={'pc-card pc-card-'+t.id}>{content}</figure>;})}</div>}
 {page.kind==='summary'&&<div className="pc-materials"><span>按主要發聲材料</span><strong className="skin">皮革類：小堂鼓</strong><strong className="wood">木類：木魚</strong><strong className="metal">金屬類：鈸、京鑼、雲鑼</strong></div>}
 {page.kind==='instrument'&&track&&<div className={'pc-detail pc-detail-'+track.id}><figure className="pc-detail-photo"><Photo deck={deck} id={track.id} alt={track.name+'實物照片'}/></figure><div className="pc-detail-copy"><span className="pc-step">看演奏方法</span><h2>{track.method}</h2><p>{track.hint}</p>{track.sample?<><button className="pc-listen" disabled={preview} onClick={sample}>▶ 試聽</button><p className="pc-sample-label">{track.sampleLabel}</p></>:<a className="pc-listen" href={track.source} target="_blank" rel="noreferrer">看鼓類示範 ↗</a>}</div></div>}
 {page.kind==='analysis'&&<div className="pc-analysis-grid"><img src={src('duck-story-crayon.png')} alt="蠟筆連續情境圖：鴨子互相呼應、追逐、拌嘴及走遠；音樂聯想可有不同答案"/><div className="pc-writing"><p className="pc-writing-intro">我聽到……</p>{['音色','速度','力度'].map((term,i)=><div key={term} className={'pc-term term-'+i}><strong>{term}</strong><span>＿＿＿＿＿＿＿＿</span></div>)}</div></div>}
 {page.kind==='yunluo'&&<div className="pc-yunluo-detail"><figure><Photo deck={deck} id="yunluo" alt="雲鑼木架及多個小銅鑼"/></figure><div><span className="pc-step">金屬的聲音</span><h2>不同的小銅鑼<br/>不同的音高</h2><p className="pc-pitch-note">♪　可以演奏旋律</p></div></div>}
 {page.kind==='discovery'&&<div className="pc-discovery-grid"><figure><Photo deck={deck} id="yunluo" alt="課本雲鑼圖片"/></figure><div className="pc-fields"><div className="pc-field"><strong>樂器名稱：</strong><span className={marked(state,0)?'answer':''}>{marked(state,0)?'雲鑼':'＿＿＿＿＿＿'}</span></div><div className="pc-field method"><strong>演奏方法：</strong><span className={marked(state,1)?'answer':''}>{marked(state,1)?'以鑼槌敲打大小不同的鑼，發出不同高低的聲音。':'＿＿＿＿＿＿＿＿＿＿＿＿'}</span></div><p className="pc-feature-title">聲音特色（答案可多於一個）：</p><div className="pc-feature-options">{['有固定音高','無固定音高','清脆響亮','柔和細膩'].map((word,i)=><div key={word} className={marked(state,2)&&[0,2].includes(i)?'correct':''}><span className="pc-square"/>{word}</div>)}</div></div></div>}
 {change&&page.kind==='discovery'&&<nav className="pc-reveal-nav">{['名稱','方法','聲音'].map((text,i)=><button key={text} aria-pressed={marked(state,i)} onClick={()=>change(mark(state,i))}>{text}</button>)}</nav>}
 </>}
 {localMedia&&<div className="pc-local-media"><MediaPlayer media={localMedia} onFeedback={()=>{}}/></div>}
 </section></div>;
}
function Controls({deck,index,state,change,disabled}:DeckControlsProps){
 const [clip,setClip]=useState<{id:string;end:number;key:string}|null>(null);
 const host=useRef<HTMLElement>(null);
 useEffect(()=>setClip(null),[index]);
 useEffect(()=>{
  const el=host.current;if(!el)return;
  const stopIfHidden=()=>{if(document.visibilityState!=='visible'||el.getClientRects().length===0)setClip(null);};
  const observer=new MutationObserver(stopIfHidden);
  for(let parent=el.parentElement;parent;parent=parent.parentElement)observer.observe(parent,{attributes:true,attributeFilter:['hidden','style','class']});
  document.addEventListener('visibilitychange',stopIfHidden);window.addEventListener('pagehide',stopIfHidden);
  return()=>{observer.disconnect();document.removeEventListener('visibilitychange',stopIfHidden);window.removeEventListener('pagehide',stopIfHidden);};
 },[]);
 const p=deck.slides[index] as unknown as Page;const tracks=deck.data.tracks as Track[];const t=tracks.find(t=>t.id===p.track);return <section className="card pc-controls" ref={host}><h2>此頁功能</h2><div className="tool-bar">
 {p.kind==='assessment'&&<>{Array.from({length:answerCount(p.reviewId!)},(_,i)=><button key={i} disabled={disabled} aria-pressed={answerShown(state,i)} onClick={()=>change(answerToggle(state,i))}>{answerShown(state,i)?'隱藏':'揭示'}答案 {i+1}</button>)}<button disabled={disabled} onClick={()=>change(initialInteraction())}>重設</button></>}
 {p.kind==='assessment'&&p.reviewId==='a3'&&<><button disabled={disabled} onClick={()=>setClip({id:'ZEX4u5mCnXc',end:46,key:crypto.randomUUID()})}>播放歌曲一</button><button disabled={disabled} onClick={()=>setClip({id:'p29JUpsOSTE',end:33,key:crypto.randomUUID()})}>播放歌曲二</button><button disabled={disabled} onClick={()=>setClip(null)}>停止</button></>}
 {p.kind==='listen'&&tracks.slice(0,4).map((t,i)=><button key={t.id} disabled={disabled} aria-pressed={marked(state,i)} onClick={()=>change(mark(state,i))}>圈{t.name}</button>)}
 {p.kind==='discovery'&&['名稱','方法','聲音特色'].map((word,i)=><button key={word} disabled={disabled} aria-pressed={marked(state,i)} onClick={()=>change(mark(state,i))}>{marked(state,i)?'隱藏':'揭示'}{word}</button>)}
 {['listen','discovery'].includes(p.kind)&&<button disabled={disabled} onClick={()=>change(initialInteraction())}>重設</button>}
 {p.kind==='video'&&<><button disabled={disabled} onClick={()=>change({choice:!state.choice})}>{state.choice?'開啟影片':'關閉影片'}</button><a className="button" href={'https://www.youtube.com/watch?v='+deck.slides[index].media[0]?.src} target="_blank" rel="noreferrer">YouTube ↗</a></>}
 </div>{p.kind==='summary'&&<p className="small">引導學生按主要發聲材料分類；小堂鼓按發聲的皮膜歸入皮革類。</p>}{p.kind==='listen'&&<p className="small">這是按當次片段作出的課堂圈選，沒有預先設定的勾選答案。</p>}
 {p.kind==='assessment'&&p.reviewId==='a3'&&<p className="small">聲音由教師裝置播放；請連接課室喇叭。歌曲一 0:04–0:46；歌曲二 0:04–0:33。<a href="https://www.youtube.com/watch?v=ZEX4u5mCnXc&t=4s" target="_blank" rel="noreferrer">歌曲一 ↗</a>　<a href="https://www.youtube.com/watch?v=p29JUpsOSTE&t=4s" target="_blank" rel="noreferrer">歌曲二 ↗</a>。歌曲二原譜為 12/8，與答案頁的 3/4 不一致；請先核對。</p>}
 {p.kind==='assessment'&&p.reviewId==='a3'&&clip&&<div className="ass-teacher-clip"><iframe key={clip.key} title={clip.id==='ZEX4u5mCnXc'?'歌曲一：Twinkle Twinkle Little Star':'歌曲二：蕭邦夜曲'} src={`https://www.youtube.com/embed/${clip.id}?start=4&end=${clip.end}&autoplay=1&playsinline=1&rel=0`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen/></div>}
 {t&&<details><summary>錄音來源與授權</summary><p className="small">{t.sample?'可重用錄音：'+t.sourceTitle+' · '+t.author+' · '+t.license:'未找到可核對的開放授權單音錄音；使用官方線上示範，沒有下載／擷取音訊。'}</p><a href={t.source} target="_blank" rel="noreferrer">{t.sample?'原錄音及作者':'官方示範'} ↗</a>{t.licenseURL&&<> · <a href={t.licenseURL} target="_blank" rel="noreferrer">授權條款 ↗</a></>}</details>}
 {p.kind==='yunluo'&&<p className="small">下一頁使用香港中樂團「雲鑼Yunluo」官方示範，屬線上影片，未確認為開放授權音訊。</p>}
 {p.kind==='cover'&&<details><summary>照片與教材來源</summary><p className="small">封面：Garry Knight，Chinese Drum，CC BY 2.0；縮圖及顯示區域裁切。樂器圖片及題目：使用者提供之Unit 2 Book，P.22–23；其使用權與開放錄音不同。</p><a href="https://commons.wikimedia.org/wiki/File:Chinese_Drum_(photo_by_Garry_Knight).jpg" target="_blank" rel="noreferrer">封面照片原頁 ↗</a></details>}
 </section>;}
export default {Slide,Controls} satisfies DeckPlugin;
