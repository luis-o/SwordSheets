const fs=require('fs');
eval(fs.readFileSync((process.argv[2]||require('path').join(__dirname,'../src/Schedule.gs')),'utf8')+';global.S=SS_SCHED;');
const day=s=>Date.UTC(...s.split('-').map((v,i)=>i==1?v-1:+v))/864e5;
const str=d=>new Date(d*864e5).toISOString().slice(0,10);
const assert=(c,m)=>{if(!c){console.error('FAIL',m);process.exitCode=1}else console.log('ok',m)};
// 2026-12-21 is Monday
assert(S.dow(day('2026-12-21'))===1,'monday');
const cal=new S.Calendar(['Mon','Tue','Wed','Thu','Fri'],[day('2026-12-25')]);
assert(str(cal.finish(day('2026-12-21'),5))==='2026-12-28','5d over holiday -> Mon 28');
const t=[
 {id:'1',level:0,predecessors:''},
 {id:'2',level:1,start:day('2026-12-21'),duration:3,pct:1},
 {id:'3',level:1,duration:2,predecessors:'2',pct:0},
 {id:'4',level:1,duration:0,predecessors:'3FS+1'},
 {id:'5',level:0,duration:2,predecessors:'1SS+2'},
 {id:'6',level:0,start:day('2026-12-26'),end:day('2026-12-30')},
 {id:'7',level:0,predecessors:'8',duration:1},{id:'8',level:0,predecessors:'7',duration:1},
];
const r=S.schedule(t,{calendar:cal});
t.forEach(x=>console.log(x.id,x.level,x.start&&str(x.start),x.end&&str(x.end),x.duration,x.pct));
console.log(r.warnings);
assert(str(t[2].start)==='2026-12-24'&&str(t[2].end)==='2026-12-28','FS over holiday');
assert(str(t[3].start)==='2026-12-29'&&t[3].duration===0,'milestone lag (same day as pred end + lag)');
assert(str(t[0].start)==='2026-12-21'&&str(t[0].end)==='2026-12-29','rollup');
assert(str(t[4].start)==='2026-12-23','SS+2');
assert(str(t[5].start)==='2026-12-28'&&t[5].duration===3,'clamp level & weekend snap');
assert(r.warnings.some(w=>/Circular/.test(w)),'cycle');
// end edited
const u=[{id:'1',level:0,start:day('2026-12-21'),end:day('2026-12-23'),duration:9,changed:'end'}];
S.schedule(u,{calendar:cal}); assert(u[0].duration===3,'end edit -> duration');
const c=[{id:'1',level:0},{id:'2',level:4}]; S.buildHierarchy(c); assert(c[1].level===1&&c[1].parentIndex===0,'level clamp');
