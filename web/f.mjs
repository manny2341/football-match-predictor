import { chromium } from 'playwright';
import fs from 'fs';
const axe=fs.readFileSync('./node_modules/axe-core/axe.min.js','utf8');
const pages=['/','/picks','/leaderboard','/track-record','/account','/predict','/accumulator','/tracker','/settings','/coach','/injuries','/help','/handbook','/about','/notifications'];
const b=await chromium.launch(); let viol=0, errs=0, bt=[];
for(const path of pages){
  const p=await b.newPage({viewport:{width:1280,height:1000},colorScheme:'dark'});
  const e=[]; p.on('pageerror',x=>e.push(x.message));
  await p.goto('http://localhost:3000'+path,{waitUntil:'networkidle',timeout:25000}).catch(()=>{});
  await p.waitForTimeout(1800);
  const t=await p.evaluate(()=>document.body.innerText);
  if(/backtest|sample prediction|Liverpool v Wolves/i.test(t)) bt.push(path);
  await p.addScriptTag({content:axe});
  const r=await p.evaluate(async()=>await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
  viol+=r.violations.reduce((a,v)=>a+v.nodes.length,0); errs+=e.length;
  await p.close();
}
console.log('pages still mentioning backtest/demo:', bt.length?bt.join(', '):'NONE');
console.log('total axe violations:', viol, '| page errors:', errs);
await b.close();
