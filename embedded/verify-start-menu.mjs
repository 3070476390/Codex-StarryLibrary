import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {watchStartMenu} from './start-menu.mjs';

const folder=mkdtempSync(join(tmpdir(),'StarryMenuEvents-'));
const link=join(folder,'ChatGPT.lnk'),other=join(folder,'Unrelated.lnk');
const child=new EventEmitter();
let count=0;
const until=async expected=>{
  for(let i=0;i<50&&count<expected;i++)await wait(40);
  await wait(120);
  assert.equal(count,expected);
};
try{
  const run=async()=>{count++;return count===2?2:1;};
  const stop=watchStartMenu(child,folder,()=>{},run,50);
  writeFileSync(other,'');
  await until(0);
  // Simulate a late first notification and several writes to the same file.
  for(let i=0;i<5;i++)writeFileSync(link,String(i));
  await until(1);
  unlinkSync(link);
  await until(1);
  writeFileSync(link,'replacement');
  await until(3);  // one transient failure and one bounded retry
  stop();
  watchStartMenu(child,folder,()=>{},run,50);
  await until(4);  // existing shortcut at startup
  writeFileSync(link,'last change');
  child.emit('exit');
  await until(4);
  console.log('Start menu events, delayed creation, retry, startup and shutdown passed.');
}finally{
  child.emit('exit');
  for(const file of [link,other])try{unlinkSync(file);}catch(e){if(e.code!=='ENOENT')throw e;}
  rmdirSync(folder);
}
