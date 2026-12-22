const fs=require('fs');
const src=fs.readFileSync((process.argv[2]||require('path').join(__dirname,'../src/Data.gs')),'utf8');
const grab=(re)=>src.match(re)[0];
eval(grab(/var IMPORT_ALIASES_ = \{[\s\S]*?\n\};/)+'\n'+grab(/function importKey_[\s\S]*?\n}/)+'\n'+grab(/function parseDuration_[\s\S]*?\n}/));
const assert=(c,m)=>{if(!c){console.error('FAIL',m);process.exitCode=1}else console.log('ok',m)};
[['10d',10],['0',0],[0,0],['2w',10],['4h',1],['3.5d',4],['3ed',3],['',''],[12,12],['1,5d',2]].forEach(([i,o])=>assert(parseDuration_(i)===o,'dur '+i+' -> '+parseDuration_(i)));
// Header row of a typical Smartsheet export (column names only).
const headers=["reviewed", "Task", "Start Date", "Duration", "Predecessors", "End Date", "WBS", "Team", "Party", "Assigned To", "Status", "% Complete", "Health", "At Risk", "WBS Phase", "Critical (baseline)", "Baseline Start (v0.5)", "Baseline Finish (v0.5)", "Calendar", "Work days (Excel)", "Done when", "Source / basis", "Notes", "Day30 month"];
const map={},used={};
Object.keys(IMPORT_ALIASES_).forEach(k=>{for(let i=0;i<headers.length;i++){if(used[i])continue;const hk=importKey_(headers[i]);const hit=IMPORT_ALIASES_[k].some(a=>(k==='bStart'||k==='bEnd')?hk.indexOf(a)===0:hk===a);if(hit){map[k]=i;used[i]=true;break;}}});
console.log(Object.entries(map).map(([k,i])=>k+'='+headers[i]).join(' | '));
assert(headers[map.start]==='Start Date'&&headers[map.end]==='End Date'&&headers[map.assignee]==='Assigned To'&&headers[map.pct]==='% Complete','core mapping');
assert(headers[map.bStart].startsWith('Baseline Start')&&headers[map.bEnd].startsWith('Baseline Finish'),'baseline mapping');
assert(headers[map.wbs]==='WBS' && map.level==null,'wbs');
