const fs=require('fs');
eval(fs.readFileSync((process.argv[2]||require('path').join(__dirname,'../src/Schedule.gs')),'utf8')+';global.S=SS_SCHED;');
const day=s=>Date.UTC(...s.split('-').map((v,i)=>i==1?v-1:+v))/864e5;
const str=d=>d==null?null:new Date(d*864e5).toISOString().slice(0,10);
const assert=(c,m)=>{if(!c){console.error('FAIL',m);process.exitCode=1}else console.log('ok',m)};
const W=S.parseWorkingDays;
assert(W('Mon-Fri').join()==='1,2,3,4,5','Mon-Fri');
assert(W('Mon–Sat').join()==='1,2,3,4,5,6','Mon–Sat (en dash)');
assert(W('Sun-Sun').join()==='0,1,2,3,4,5,6','Sun-Sun = every day');
assert(W('Sun to Thu').join()==='0,1,2,3,4','Sun to Thu');
assert(W('Fri-Mon').join()==='0,1,5,6','wraps');
assert(W('Mon, Tue, Wed, Thu, Fri').join()==='1,2,3,4,5','list');
assert(W('all').length===7 && W('every day').length===7,'all');
assert(W(['Mon','Tue']).join()==='1,2','array');
assert(W('monday-friday').join()==='1,2,3,4,5','long names, lower case');
const cals={SW:{workingDays:'Mon-Fri'},A1:{workingDays:'Mon-Sat'},KF:{workingDays:'Sun-Sun',holidays:[day('2027-01-01')]}};
const run=(t,o)=>S.schedule(t,Object.assign({workingDays:'Mon-Fri',calendars:cals},o||{}));
// Mon 4 Jan 2027. A1 task 6 days: Mon-Sat -> ends Sat 9
let t=[{id:'1',level:0,start:day('2027-01-04'),duration:6,calendar:'A1'}]; run(t);
assert(str(t[0].end)==='2027-01-09','A1 6d ends Saturday');
t=[{id:'1',level:0,start:day('2027-01-04'),duration:6,calendar:'SW'}]; run(t);
assert(str(t[0].end)==='2027-01-11','SW 6d ends next Monday');
t=[{id:'1',level:0,start:day('2026-12-30'),duration:5,calendar:'KF'}]; run(t);
assert(str(t[0].end)==='2027-01-04','KF every day except its own 1 Jan holiday (30,31,2,3,4)');
t=[{id:'1',level:0,start:day('2027-01-02'),duration:1,calendar:'SW'}]; run(t);
assert(str(t[0].start)==='2027-01-04','SW start on Saturday snaps to Monday');
t=[{id:'1',level:0,start:day('2027-01-02'),duration:1,calendar:'A1'}]; run(t);
assert(str(t[0].start)==='2027-01-02','A1 can start on Saturday');
// A1 task ends Saturday -> SW successor starts Monday (not Tuesday)
t=[{id:'1',level:0,start:day('2027-01-04'),duration:6,calendar:'A1'},{id:'2',level:0,duration:2,predecessors:'1',calendar:'SW'}]; run(t);
assert(str(t[1].start)==='2027-01-11' && str(t[1].end)==='2027-01-12','SW after A1 Saturday finish: Mon 11');
// SW ends Fri -> KF successor starts Saturday
t=[{id:'1',level:0,start:day('2027-01-04'),duration:5,calendar:'SW'},{id:'2',level:0,duration:2,predecessors:'1',calendar:'KF'}]; run(t);
assert(str(t[1].start)==='2027-01-09' && str(t[1].end)==='2027-01-10','KF after SW Friday: Sat 9 - Sun 10');
// Lag counted in successor calendar: A1 successor FS+2 after SW Friday -> Sat is day 1 for A1 -> +2 = Tue 12
t=[{id:'1',level:0,start:day('2027-01-04'),duration:5,calendar:'SW'},{id:'2',level:0,duration:1,predecessors:'1FS+2',calendar:'A1'}]; run(t);
assert(str(t[1].start)==='2027-01-12','A1 FS+2 after Friday: Sat(0) Mon(1) Tue(2)');
// Milestone after A1 Saturday finish, milestone in SW calendar -> Monday
t=[{id:'1',level:0,start:day('2027-01-04'),duration:6,calendar:'A1'},{id:'2',level:0,duration:0,predecessors:'1',calendar:'SW'}]; run(t);
assert(str(t[1].start)==='2027-01-11','SW milestone after A1 Saturday -> Monday');
// Milestone with default calendar after SW Friday -> same Friday
t=[{id:'1',level:0,start:day('2027-01-04'),duration:5},{id:'2',level:0,duration:0,predecessors:'1'}]; run(t);
assert(str(t[1].start)==='2027-01-08','default milestone same day');
// Unknown calendar warns, uses default
t=[{id:'1',level:0,start:day('2027-01-04'),duration:6,calendar:'XX'}]; let r=run(t);
assert(str(t[0].end)==='2027-01-11' && r.warnings.some(w=>/Calendar "XX"/.test(w)),'unknown calendar warns');
// case-insensitive
t=[{id:'1',level:0,start:day('2027-01-04'),duration:6,calendar:'a1'}]; run(t);
assert(str(t[0].end)==='2027-01-09','calendar names ignore case');
// Forecast & critical path across calendars
t=[{id:'1',level:0,start:day('2027-01-04'),duration:6,calendar:'A1',pct:0.5},{id:'2',level:0,duration:2,predecessors:'1',calendar:'SW'},
   {id:'3',level:0,start:day('2027-01-04'),duration:2,calendar:'SW'}];
run(t,{today:day('2027-01-08')});
console.log(t.map(x=>x.id+' '+str(x.eStart)+'..'+str(x.eEnd)+' f'+x.float+(x.critical?' C':'')).join(' | '));
assert(str(t[0].eEnd)==='2027-01-11','A1 half done on Fri 8: 3 days left = Fri, Sat, Mon 11');
assert(t[0].critical && t[1].critical,'chain across calendars is critical');
assert(t[2].float>0 && !t[2].critical,'parallel SW task has float');
// typed start on driven task in A1 calendar: lag counted in A1 days
t=[{id:'1',level:0,start:day('2027-01-04'),duration:5,calendar:'SW'},{id:'2',level:0,duration:1,predecessors:'1',calendar:'A1'}];
t[1].start=day('2027-01-12'); t[1].changed='start'; run(t);
assert(t[1].predecessors==='1+2' && str(t[1].start)==='2027-01-12','lag adjust in A1 days ('+t[1].predecessors+')');
// Parent rolls up with default calendar
t=[{id:'1',level:0},{id:'2',level:1,start:day('2027-01-04'),duration:6,calendar:'A1'}]; run(t);
assert(t[0].duration===5 && str(t[0].end)==='2027-01-09','parent spans Mon-Sat, counted in default calendar as 5d');
