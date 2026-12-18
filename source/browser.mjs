import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export function testDirectory(group) {
  const folder = new URL('../output/测试记录/' + group + '/', import.meta.url);
  mkdirSync(folder, {recursive:true});
  return folder;
}

export async function inBrowser(task) {
  const executable = [
    process.env.PROGRAMFILES + '/Google/Chrome/Application/chrome.exe',
    process.env['PROGRAMFILES(X86)'] + '/Microsoft/Edge/Application/msedge.exe'
  ].find(path => existsSync(path));
  const profile = mkdtempSync(join(tmpdir(), 'CodexSplashReview-'));
  const browser = spawn(executable, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-sync', '--disable-background-networking', '--disable-extensions',
    '--disable-component-update', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, 'about:blank'
  ], {windowsHide:true, stdio:['ignore','ignore','pipe']});
  let diagnostic = '', ws;
  browser.stderr.on('data', x => diagnostic = (diagnostic + x).slice(-1200));
  const marker = join(profile, 'DevToolsActivePort');
  try {
    for (let i = 0; i < 170 && !existsSync(marker) && browser.exitCode === null; i++) await delay(75);
    if (!existsSync(marker)) throw Error('Chrome unavailable: ' + diagnostic);
    const port = readFileSync(marker, 'utf8').split('\n')[0].trim();
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((yes,no) => {ws.onopen = yes; ws.onerror = no;});
    const calls = new Map();
    let serial = 0;
    const send = (method,params={}) => new Promise((yes,no) => {
      const id = ++serial;
      calls.set(id,{yes,no});
      ws.send(JSON.stringify({method, params, id}));
    });
    ws.onmessage = event => {
      const data = JSON.parse(event.data);
      if (data.method === 'Runtime.exceptionThrown') console.error(data.params.exceptionDetails);
      if (!calls.has(data.id)) return;
      const {yes,no} = calls.get(data.id);
      calls.delete(data.id);
      if (data.error) no(Error(data.error.message));
      else yes(data.result);
    };
    ws.onclose = () => {for(const {no} of calls.values()) no(Error('Browser closed'));};
    const evaluate = async expression => {
      const r = await send('Runtime.evaluate',{expression, awaitPromise:true, returnByValue:true, userGesture:true});
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    await send('Runtime.enable');
    await send('Page.enable');
    try { return await task({send,evaluate,delay}); }
    finally { await send('Browser.close').catch(() => {}); }
  } finally {
    ws?.close();
    if (browser.exitCode === null) {
      await delay(500);
      if (browser.exitCode === null) browser.kill();
    }
  }
}
