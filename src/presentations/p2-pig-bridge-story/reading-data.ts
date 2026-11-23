export type ReadingPage = { id:string; image:string; lines:string[]; beats:(string|null)[][] };
export const FRONT:ReadingPage[] = [
 {id:'pg-recap-1',image:'worried-pig.jpg',lines:['小木橋，上下搖，','有隻小豬想過橋。'],beats:[['小木','橋',null,'上下','搖',null],['有隻','小豬','想過','橋',null]]},
 {id:'pg-recap-2',image:'worried-pig.jpg',lines:['站不穩，走不動，','踏上橋頭心亂跳，'],beats:[['站不','穩',null,'走不','動',null],['踏上','橋頭','心亂','跳',null]]},
 {id:'pg-recap-3',image:'worried-pig.jpg',lines:['頭上麻雀吱吱叫，','橋下流水偷偷笑，'],beats:[['頭上','麻雀','吱吱','叫',null],['橋下','流水','偷偷','笑',null]]},
 {id:'pg-recap-4',image:'pig-bridge.jpg',lines:['小豬慌忙地呼叫：','「爸爸請抱我過橋。」'],beats:[['小豬','慌忙','地呼','叫',null],['爸爸','請抱','我過','橋',null]]},
];
// Teacher-proposed continuation; the textbook does not prescribe rhythm notation.
export const BACK:ReadingPage[] = [
 {id:'pg-read-1',image:'fish-advice.jpg',lines:['河裏小魚游上來，','對着小豬輕輕說：'],beats:[['河裏','小魚','游上','來',null],['對着','小豬','輕輕','說',null]]},
 {id:'pg-read-2',image:'fish-advice.jpg',lines:['「別怕別怕別害怕！','一步步，小心走，'],beats:[['別怕','別怕','別害','怕',null],['一步','步',null,'小心','走',null]]},
 {id:'pg-read-3',image:'brave-crossing.jpg',lines:['兩眼望前別停留。」','小豬勇敢走過橋，','魚兒樂得尾巴搖。'],beats:[['兩眼','望前','別停','留',null],['小豬','勇敢','走過','橋',null],['魚兒','樂得','尾巴','搖',null]]},
];
export type ReadingEvent={beat:number;duration:number;pane:number;line:number;char:number;kind:'word'|'rest'};
export function compileReading(pages:ReadingPage[]) {
 let beat=0;const events:ReadingEvent[]=[],ranges:{start:number;end:number}[]=[];
 pages.forEach((page,pane)=>{
  const start=beat;
  page.lines.forEach((line,row)=>{
   const letters=Array.from(line),positions=letters.map((c,i)=>/[\u3400-\u9fff]/.test(c)?i:-1).filter(i=>i>=0);
   if(page.beats[row].filter(Boolean).join('')!==positions.map(i=>letters[i]).join(''))throw Error('Rhythm/text mismatch: '+line);
   let index=0;
   page.beats[row].forEach(group=>{
    if(group===null)events.push({beat,duration:1,pane,line:row,char:-1,kind:'rest'});
    else Array.from(group).forEach((_,i)=>events.push({beat:beat+i/group.length,duration:1/group.length,pane,line:row,char:positions[index++],kind:'word'}));
    beat++;
   });
  });ranges.push({start,end:beat});
 });return {events,ranges,total:beat};
}
