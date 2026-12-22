const fs=require('fs');
eval(fs.readFileSync((process.argv[2]||require('path').join(__dirname,'../src/Schedule.gs')),'utf8')+';global.S=SS_SCHED;');
const day=s=>Date.UTC(...s.split('-').map((v,i)=>i==1?v-1:+v))/864e5;
const str=d=>d==null?null:new Date(d*864e5).toISOString().slice(0,10);
const assert=(c,m)=>{if(!c){console.error('FAIL',m);process.exitCode=1}else console.log('ok',m)};
const cal=new S.Calendar(['Mon','Tue','Wed','Thu','Fri'],[]);
const run=(t,o)=>S.schedule(t,Object.assign({calendar:cal},o||{}));
// Phase 1 (A 5d from Mon 4 Jan), Phase 2 depends on Phase 1: X (no preds, 3d), Y after X 2d
const mk=()=>[
 {id:'1',level:0},
 {id:'2',level:1,start:day('2027-01-04'),duration:5},
 {id:'3',level:0,predecessors:'1'},
 {id:'4',level:1,start:day('2026-12-01'),duration:3},
 {id:'5',level:1,duration:2,predecessors:'4'},
];
let t=mk(), r=run(t);
assert(r.warnings.length===0,'no warnings '+r.warnings);
assert(str(t[3].start)==='2027-01-11','child without preds starts after phase 1 (Mon 11 Jan)');
assert(str(t[4].start)==='2027-01-14','sibling chain follows');
assert(str(t[2].start)==='2027-01-11' && str(t[2].end)==='2027-01-15','phase 2 rolls up');
assert(t[3].drivenByPredecessors,'child marked driven');
// Moving phase 1 later pulls phase 2
t=mk(); t[1].start=day('2027-01-11'); r=run(t);
assert(str(t[3].start)==='2027-01-18','phase 2 follows phase 1');
// Lag: phase pred 1+2
t=mk(); t[2].predecessors='1+2'; run(t);
assert(str(t[3].start)==='2027-01-13','phase lag applied');
// FF on a parent is ignored with a warning
t=mk(); t[2].predecessors='1FF'; r=run(t);
assert(r.warnings.some(w=>/FS and SS/.test(w)),'FF on parent warns');
// Parent depends on own child -> warning
t=mk(); t[2].predecessors='4'; r=run(t);
assert(r.warnings.some(w=>/own row/.test(w)),'parent->own child warns');
// Child depends on its parent -> warning
t=mk(); t[4].predecessors='3'; r=run(t);
assert(r.warnings.some(w=>/own parent/.test(w)),'child->own parent warns');
// Leaf depending on a phase row (FS to parent)
t=mk(); t.push({id:'6',level:0,duration:1,predecessors:'3'}); run(t);
assert(str(t[5].start)==='2027-01-18','task after a phase');

// --- typed start on a driven task keeps link, adjusts lag
const mk2=()=>[
 {id:'1',level:0,start:day('2027-01-04'),duration:5},   // ends Fri 8
 {id:'2',level:0,duration:3,predecessors:'1'},          // Mon 11
];
t=mk2(); t[1].start=day('2027-01-14'); t[1].changed='start'; r=run(t);
assert(str(t[1].start)==='2027-01-14' && t[1].predecessors==='1+3','later: "1" -> "1+3" ('+t[1].predecessors+')');
assert(t[1].predecessorsChanged && r.warnings.some(w=>/kept your start/.test(w)),'reported');
t=mk2(); t[1].predecessors='1+3'; t[1].start=day('2027-01-07'); t[1].changed='start'; run(t);
assert(str(t[1].start)==='2027-01-07' && t[1].predecessors==='1-2','earlier: "1+3" -> "1-2" ('+t[1].predecessors+')');
t=mk2(); t[1].predecessors='1+3'; t[1].start=day('2027-01-11'); t[1].changed='start'; run(t);
assert(str(t[1].start)==='2027-01-11' && t[1].predecessors==='1','back to plain "1"');
// weekend typed start snaps to Monday
t=mk2(); t[1].start=day('2027-01-16'); t[1].changed='start'; run(t);
assert(str(t[1].start)==='2027-01-18' && t[1].predecessors==='1+5','weekend snaps ('+t[1].predecessors+')');
// two preds: only the driving one changes when moving later
t=[{id:'1',level:0,start:day('2027-01-04'),duration:5},{id:'2',level:0,start:day('2027-01-04'),duration:2},
   {id:'3',level:0,duration:1,predecessors:'1, 2SS'}];
t[2].start=day('2027-01-13'); t[2].changed='start'; run(t);
assert(t[2].predecessors==='1+2, 2SS','only driving link changes ('+t[2].predecessors+')');
// moving earlier: every link that would block changes
t=[{id:'1',level:0,start:day('2027-01-04'),duration:5},{id:'2',level:0,start:day('2027-01-04'),duration:4},
   {id:'3',level:0,duration:1,predecessors:'1, 2'}];
t[2].start=day('2027-01-06'); t[2].changed='start'; run(t);
assert(str(t[2].start)==='2027-01-06' && t[2].predecessors==='1-3, 2-2','earlier: both links ('+t[2].predecessors+')');
// start+end typed together: duration and lag both follow
t=mk2(); t[1].start=day('2027-01-12'); t[1].end=day('2027-01-19'); t[1].changed='start+end'; run(t);
assert(str(t[1].start)==='2027-01-12' && str(t[1].end)==='2027-01-19' && t[1].duration===6 && t[1].predecessors==='1+1','start+end');
// inherited: later adds own link; earlier refused
t=mk(); t[3].start=day('2027-01-13'); t[3].changed='start'; r=run(t);
assert(str(t[3].start)==='2027-01-13' && t[3].predecessors==='1+2','inherited later -> own link "1+2" ('+t[3].predecessors+')');
t=mk(); t[3].start=day('2027-01-05'); t[3].changed='start'; r=run(t);
assert(str(t[3].start)==='2027-01-11' && r.warnings.some(w=>/cannot start that early/.test(w)),'inherited earlier refused');
// untouched start does not rewrite
t=mk2(); t[1].start=day('2027-01-11'); t[1].changed='start'; run(t);
assert(!t[1].predecessorsChanged,'no-op when start equals constraint');
// forecast with inherited link
t=mk(); t[1].pct=0.2; run(t,{today:day('2027-01-11')});
assert(str(t[1].eEnd)==='2027-01-14','A ETA');
assert(str(t[3].eStart)==='2027-01-15','phase child ETA follows inherited link');
assert(t[1].critical,'A critical');
