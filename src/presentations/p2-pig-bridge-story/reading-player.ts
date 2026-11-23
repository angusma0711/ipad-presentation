import {BACK,FRONT,compileReading} from './reading-data';
// One audio clock and one animation loop per open reading window, including across horizontal panels.
export function attachReading(page:HTMLElement) {
 const isFront=page.id.startsWith('pg-recap-');
 const all=isFront?FRONT:BACK;
 const initial=all.findIndex(p=>p.id===page.id);
 const supported=initial>=0||page.id==='pg-whole';
 let layer:HTMLElement|null=null,ctx:AudioContext|null=null,frame=0,request=0;
 let clock:'audio'|'visual'='visual',playing=false,paused=false,elapsed=0,origin=0,nextClick=0,pane=0;
 let bpm=72,sound=true;
 let compiled=compileReading(all.slice(Math.max(0,initial)));
 const nodes=new Set<OscillatorNode>();const inertBefore=new Map<HTMLElement,boolean>();
 const now=()=>clock==='audio'&&ctx?ctx.currentTime:performance.now()/1000;
 const position=()=>playing?now()-origin:elapsed;
 const seconds=()=>60/bpm;
 function silence(){nodes.forEach(o=>{try{o.stop()}catch{/* Already stopped. */}});nodes.clear()}
 function pause(){if(!playing)return;elapsed=position();playing=false;paused=true;request++;cancelAnimationFrame(frame);silence();draw()}
 function stop(){request++;playing=false;paused=false;elapsed=0;nextClick=0;cancelAnimationFrame(frame);silence();pane=0;draw()}
 function close(){stop();layer?.remove();layer=null;page.classList.remove('pg-reading-active');inertBefore.forEach((value,el)=>{el.inert=value});inertBefore.clear()}
 function clickAt(at:number,accent:boolean){
  if(!ctx||!sound)return;const osc=ctx.createOscillator(),gain=ctx.createGain();
  osc.type='sine';osc.frequency.setValueAtTime(accent?960:720,at);
  gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(.12,at+.004);gain.gain.exponentialRampToValueAtTime(.0001,at+.055);
  osc.connect(gain).connect(ctx.destination);nodes.add(osc);osc.onended=()=>{nodes.delete(osc);osc.disconnect();gain.disconnect()};osc.start(at);osc.stop(at+.065);
 }
 function draw(){
  if(!layer)return;const t=position()/seconds(),beat=t-4;
  // Move during the final rest, so the next panel is settled before its first syllable.
  const upcoming=compiled.ranges.findIndex((r,i)=>i<compiled.ranges.length-1&&beat>=r.end-.5&&beat<compiled.ranges[i+1].end-.5);
  pane=upcoming>=0?upcoming+1:beat<0?0:Math.max(0,compiled.ranges.findIndex(r=>beat>=r.start&&beat<r.end));
  if(beat>=compiled.total)pane=compiled.ranges.length-1;
  const track=layer.querySelector<HTMLElement>('.pg-reading-track')!;track.style.transform=`translateX(-${pane*100}%)`;
  layer.querySelectorAll<HTMLElement>('[data-reading-pane]').forEach((el,i)=>{el.setAttribute('aria-hidden',String(i!==pane));el.inert=i!==pane});
  const active=compiled.events.find(e=>beat>=e.beat&&beat<e.beat+e.duration);
  layer.querySelectorAll('.pg-singing').forEach(el=>el.classList.remove('pg-singing'));
  if(active?.kind==='word')layer.querySelector(`[data-reading-pane="${active.pane}"] [data-line="${active.line}"] [data-char="${active.char}"]`)?.classList.add('pg-singing');
  const status=layer.querySelector<HTMLElement>('.pg-reading-status')!;
  const end=beat>=compiled.total;
  const statusText=end?'朗讀完成':paused?'已暫停':!playing?'準備好再開始':beat<0?`預備 ${Math.min(4,Math.max(1,Math.floor(t)+1))} / 4`:active?.kind==='rest'?'休息一拍':'一起讀';
  if(status.textContent!==statusText)status.textContent=statusText;
  status.classList.toggle('pg-resting',!!active&&active.kind==='rest'&&playing);
  const pulse=layer.querySelector<HTMLElement>('.pg-reading-pulse')!;
  pulse.style.opacity=playing?String(1-(t-Math.floor(t))*.7):'.35';
  layer.querySelector<HTMLElement>('.pg-reading-page')!.textContent=`${pane+1} / ${compiled.ranges.length} 頁`;
  const play=layer.querySelector<HTMLButtonElement>('[data-reader="play"]')!;
  layer.querySelector<HTMLButtonElement>('[data-reader="audio"]')!.hidden=!(playing&&sound&&clock==='visual');
  play.textContent=playing?'暫停':paused?'繼續':'開始朗讀';
  layer.querySelector<HTMLSelectElement>('[data-reader="bpm"]')!.disabled=playing||paused;
 }
 function loop(){
  if(!playing||!layer)return;
  const t=position(),limit=(4+compiled.total)*seconds();
  if(ctx&&clock==='audio'){
   while(nextClick<(4+compiled.total)&&nextClick*seconds()<=t+.10){
    if(nextClick*seconds()>=t-.03)clickAt(Math.max(ctx.currentTime,origin+nextClick*seconds()),nextClick<4);
    nextClick++;
   }
  }
  draw();
  if(t>=limit){elapsed=limit;playing=false;paused=false;silence();draw();return}
  frame=requestAnimationFrame(loop);
 }
 async function play(){
  if(playing){pause();return}if(!layer)return;
  const token=++request;
  if(elapsed>=(4+compiled.total)*seconds())elapsed=0;
  clock='visual';
  try{
   const Audio=window.AudioContext||(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
   if(Audio){if(!ctx){ctx=new Audio();ctx.addEventListener('statechange',()=>{if(ctx?.state!=='running')pause()})}await Promise.race([ctx.resume(),new Promise(resolve=>window.setTimeout(resolve,300))]);if(ctx.state==='running')clock='audio'}
  }catch{/* Visual timing still works when audio is unavailable. */}
  if(token!==request||!layer)return;
  origin=now()-elapsed;nextClick=Math.ceil(elapsed/seconds());playing=true;paused=false;loop();
 }
 function seek(delta:number){
  const index=Math.max(0,Math.min(compiled.ranges.length-1,pane+delta));
  request++;playing=false;paused=true;cancelAnimationFrame(frame);silence();elapsed=(4+compiled.ranges[index].start)*seconds();pane=index;draw();
 }
 const escape=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
 function open(){
  if(!supported)return;if(layer){void play();return}
  compiled=compileReading(all.slice(Math.max(0,initial)));elapsed=0;pane=0;
  layer=document.createElement('section');layer.className='pg-reading-layer';layer.setAttribute('role','dialog');layer.setAttribute('aria-label','跟拍朗讀');layer.setAttribute('aria-modal','true');
  const img=page.querySelector<HTMLImageElement>('img');const base=img?new URL('.',img.src).href:new URL('media/p2-pig-bridge-story/images/',document.baseURI).href;
  layer.innerHTML=`<header class="pg-reading-head"><h2>${isFront?'前半部':'後半部'}跟拍朗讀</h2><p>${isFront?'沿用上一課節奏':'教師建議節奏'} · 跟着亮點讀</p></header><div class="pg-reading-window"><div class="pg-reading-track">${all.slice(Math.max(0,initial)).map((p,i)=>`<article class="pg-reading-pane" data-reading-pane="${i}"><img src="${escape(base+p.image)}" alt="" aria-hidden="true"><div class="pg-reading-copy">${p.lines.map((line,j)=>`<p data-line="${j}">${Array.from(line).map((ch,k)=>`<span data-char="${k}">${escape(ch)}</span>`).join('')}</p>`).join('')}</div></article>`).join('')}</div></div><div class="pg-reading-feedback"><i class="pg-reading-pulse" aria-hidden="true"></i><strong class="pg-reading-status" role="status"></strong><span class="pg-reading-page"></span><button type="button" data-reader="audio" hidden>點按啟用拍子聲</button></div><nav class="pg-reader-controls" aria-label="跟拍朗讀控制"><label>速度 <select data-reader="bpm"><option>60</option><option selected>72</option><option>80</option><option>100</option></select></label><label><input type="checkbox" data-reader="sound" checked>拍子聲</label><button type="button" data-reader="play">開始朗讀</button><button type="button" data-reader="stop">重來</button><button type="button" data-reader="close">返回課件</button></nav>`;
  layer.querySelector<HTMLSelectElement>('[data-reader="bpm"]')!.value=String(bpm);
  layer.querySelector<HTMLInputElement>('[data-reader="sound"]')!.checked=sound;
  layer.addEventListener('click',event=>{
   const value=(event.target as HTMLElement).closest<HTMLElement>('[data-reader]')?.dataset.reader;
   if(value==='audio'){pause();void play()}if(value==='play')void play();if(value==='stop')stop();if(value==='close')close();
   if(value)event.stopPropagation();
  });
  layer.addEventListener('change',event=>{
   const el=event.target as HTMLInputElement;
   if(el.dataset.reader==='sound'){sound=el.checked;if(!sound)silence()}
   if(el.dataset.reader==='bpm'){bpm=Number(el.value);elapsed=0;draw()}
  });
  [...page.children].forEach(el=>{if(el instanceof HTMLElement){inertBefore.set(el,el.inert);el.inert=true}});
  page.append(layer);layer.tabIndex=-1;layer.focus({preventScroll:true});page.classList.add('pg-reading-active');draw();void play();
 }
 const visibility=()=>{if(document.hidden)pause()};document.addEventListener('visibilitychange',visibility);

 return {
  isOpen:()=>!!layer,
  action:(action:string)=>{if(action==='pg-read-play')open();if(action==='pg-read-pause')pause();if(action==='pg-read-stop')close()},
  handleKey:(event:KeyboardEvent)=>{
   if(!layer||event.ctrlKey||event.metaKey||event.altKey)return false;if(event.key==='Escape'){close();return true}
   if(event.target instanceof HTMLElement&&event.target.closest('input,select,button'))return false;
   if(event.repeat)return true;
   if(event.code==='Space'){void play();return true}
   if(event.key==='ArrowLeft'){seek(-1);return true}if(event.key==='ArrowRight'){seek(1);return true}return false;
  },
  destroy:()=>{close();document.removeEventListener('visibilitychange',visibility);void ctx?.close().catch(()=>{})},
 };
}
