// Read the current Store registration. Never launch the personal client in this test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {join,dirname} from 'node:path';
import {EventEmitter} from 'node:events';
import {mock} from 'node:test';
import {installed,startClient} from './client.mjs';

const {exe,alias}=installed();
assert.equal(alias,join(process.env.LOCALAPPDATA,'Microsoft','WindowsApps',
  'OpenAI.Codex_2p2nqsd0c76g0','chatgpt-desktop.exe'));
assert.notEqual(alias,exe);
assert.equal(fs.readlinkSync(alias).toLowerCase(),exe.toLowerCase());
const fake=Object.assign(new EventEmitter(),{pid:12345});
try {
  const launches=mock.method(cp,'spawn',()=>fake);
  syncBuiltinESMExports();
  let accepted;
  assert.equal(startClient(false,(pid,folder)=>{accepted={pid,folder}}),fake);
  assert.deepEqual(accepted,{pid:fake.pid,folder:undefined});
  const [image,args,opts]=launches.mock.calls[0].arguments;
  assert.equal(image,alias);
  assert.equal(opts.argv0,exe);
  assert.equal(opts.cwd,dirname(exe));
  assert.deepEqual(args,['--remote-debugging-pipe']);
  assert.deepEqual(opts.stdio.slice(3),['pipe','pipe']);
  for(const key of ['CODEX_HOME','CODEX_ELECTRON_USER_DATA_PATH'])
    assert.equal(opts.env[key],process.env[key]);

  // Missing and stale aliases must reach the registered AppId fallback.
  const link=mock.method(fs,'readlinkSync',()=>exe+'.old');
  syncBuiltinESMExports();
  assert.throws(()=>startClient(false,()=>{}),/package-alias/);
  link.mock.mockImplementation(()=>{throw Error('missing')});
  assert.throws(()=>startClient(false,()=>{}),/package-alias/);
  assert.equal(launches.mock.callCount(),1);
  console.log('Verified registered App alias, profile, private pipe and refusal of stale or missing aliases.');
}finally{
  mock.restoreAll();
  syncBuiltinESMExports();
}
