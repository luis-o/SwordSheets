const fs=require('fs');
eval(fs.readFileSync((process.argv[2]||require('path').join(__dirname,'../src/Schedule.gs')),'utf8')+';global.S=SS_SCHED;');
const day=s=>Date.UTC(...s.split('-').map((v,i)=>i==1?v-1:+v))/864e5;
const str=d=>d==null?null:new Date(d*864e5).toISOString().slice(0,10);
const assert=(c,m)=>{if(!c){console.error('FAIL',m);process.exitCode=1}else console.log('ok',m)};
const cal=new S.Calendar(['Mon','Tue','Wed','Thu','Fri'],[]);
// Plan: A Mon 7 Dec 5d (done 40%), B after A 3d, C SS with B +1 3d (parallel, shorter -> float), D after B & C 2d
const mk=()=>[
 {id:'1',level:0,start:day('2026-12-07'),duration:5,pct:0.4},
 {id:'2',level:0,duration:3,predecessors:'1'},
 {id:'3',level:0,duration:1,predecessors:'2SS'},
 {id:'4',level:0,duration:2,predecessors:'2, 3',status:''},
 {id:'5',level:0,start:day('2026-12-07'),duration:1,pct:1,status:'Complete'},
];
// today = Tue 22 Dec: A planned to end Fri 11 Dec, 60% left of 5d = 3d -> ETA Thu 24 Dec
let t=mk(); S.schedule(t,{calendar:cal,today:day('2026-12-22'),completeStatus:'Complete'});
t.forEach(x=>console.log(x.id,str(x.start),str(x.end),'| E',str(x.eStart),str(x.eEnd),'var',x.variance,'float',x.float,x.critical?'CRIT':''));
assert(str(t[0].end)==='2026-12-11','plan A unchanged');
assert(str(t[0].eEnd)==='2026-12-24','A ETA from remaining work');
assert(str(t[1].eStart)==='2026-12-25','B expected after A ETA');
assert(str(t[1].eEnd)==='2026-12-29','B ETA');
assert(str(t[3].eStart)==='2026-12-30','D after B');
assert(t[3].variance>0,'D slips vs plan');
assert(t[0].critical&&t[1].critical&&t[3].critical,'A,B,D critical');
assert(!t[2].critical && t[2].float===2,'C has 2d float');
assert(!t[4].critical && str(t[4].eEnd)==='2026-12-07','done task keeps plan');
// baseline variance
t=mk(); t[3].bEnd=day('2026-12-31'); S.schedule(t,{calendar:cal,today:day('2026-12-22'),completeStatus:'Complete'});
assert(t[3].variance===0,'variance vs baseline (ETA = baseline)');
// on-track: today before plan -> ETA = plan
t=mk(); S.schedule(t,{calendar:cal,today:day('2026-12-08'),completeStatus:'Complete'});
assert(t.every(x=>x.eEnd===x.end),'on track → ETA equals plan');
// parent rollup of ETA
t=[{id:'1',level:0},{id:'2',level:1,start:day('2026-12-07'),duration:2},{id:'3',level:1,duration:2,predecessors:'2'}];
S.schedule(t,{calendar:cal,today:day('2026-12-22')});
assert(str(t[0].eStart)==='2026-12-22'&&str(t[0].eEnd)==='2026-12-25','parent ETA rollup (not started → from today)');
t=[{id:'1',level:0},{id:'2',level:1,start:day('2026-12-21'),duration:2,pct:1},{id:'3',level:1,duration:2,predecessors:'2'},{id:'4',level:0,duration:5,predecessors:'1'},{id:'5',level:0,start:day('2026-12-21'),duration:1}];
S.schedule(t,{calendar:cal,today:day('2026-12-22')});
assert(t[0].float===0 && t[0].critical,'parent float = min of open children');
