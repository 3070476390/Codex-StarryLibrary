// Run after building the local preview. Default: full scene; --closeup: portrait; --face: facial details.
// --frames-only --times=0,6.5,7,8 saves individual PNGs without starting an encoder.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { rename, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { inBrowser } from '../../source/browser.mjs';
import { mp4 } from '../../source/video.mjs';

const args = process.argv.slice(2);
const focus = args.includes('--face') ? 'face' : args.includes('--closeup');
const uhd = true;
const [width, height] = focus ? [1600, 900] : [3840, 2160];
const fps = 30, seconds = 16, group = uhd ? fps : fps * 2;
const stem = '../../雪落长街-冬日微风';
const page = new URL(stem+'.html', import.meta.url);
mkdirSync(new URL('../../预览/雪落长街/', import.meta.url), {recursive:true});
const movie = new URL('../../预览/雪落长街/雪落长街-冬日微风'+(focus==='face'?'-脸部特写':focus?'-人物特写':'')+'.mp4', import.meta.url);
if (!existsSync(page)) throw Error('Preview not built: ' + fileURLToPath(page));
page.search = '?render=1';

// This function runs in the isolated local preview. Keep a single AVC configuration
// and transfer one second at a time so the browser never retains the entire film.
async function configureWinterEncoder({width, height, fps, focus}) {
  if (!window.VideoEncoder || !window.VideoFrame) throw Error('WebCodecs H.264 encoding unavailable');
  const config = {
    codec: width===3840 ? 'avc1.420034' : 'avc1.420029', width, height, framerate: fps,
    bitrate: focus ? 20_000_000 : 57_000_000,
    latencyMode: 'quality', hardwareAcceleration: 'prefer-software', avc: {format: 'avc'}
  };
  if (!(await VideoEncoder.isConfigSupported(config)).supported) {
    config.hardwareAcceleration = 'no-preference';
    if (!(await VideoEncoder.isConfigSupported(config)).supported)
      throw Error('Unsupported AVC configuration: ' + JSON.stringify(config));
  }
  const base64 = bytes => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 16384)
      s += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(s);
  };
  let description, failure;
  const frames = [];
  const encoder = new VideoEncoder({
    output(chunk, metadata) {
      if (metadata?.decoderConfig?.description) {
        const current = base64(new Uint8Array(metadata.decoderConfig.description));
        if (description && description !== current) failure = Error('AVC configuration changed midstream');
        description = current;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({timestamp: chunk.timestamp, key: chunk.type === 'key', data: base64(data)});
    },
    error(error) { failure = error; }
  });
  encoder.configure(config);
  const timestamp = i => Math.round(i * 1e6 / fps);
  window.encodeWinterGroup = async (start, count, last) => {
    let i = start;
    try {
      for (; i < start + count; i++) {
        while (encoder.encodeQueueSize >= 5 && !failure)
          await new Promise(resolve => setTimeout(resolve, 4));
        if (failure) throw failure;
        const canvas = window.renderWinter(i / fps, width, height, focus);
        if (canvas?.width !== width || canvas?.height !== height) throw Error('Incorrect render size');
        const frame = new VideoFrame(canvas, {
          timestamp: timestamp(i), duration: timestamp(i + 1) - timestamp(i)
        });
        try { encoder.encode(frame, {keyFrame: i === start}); }
        finally { frame.close(); }
      }
      await encoder.flush();
      if (failure) throw failure;
      if (!description || !frames[0]?.key || frames.length !== count ||
          frames.some((frame, n) => frame.timestamp !== timestamp(start + n)))
        throw Error('Missing or reordered AVC output (' + frames.length + '/' + count + ')');
      if (last) encoder.close();
      return {description, frames: frames.splice(0)};
    } catch (error) {
      if (encoder.state !== 'closed') encoder.close();
      throw Error('Frame ' + i + ', ' + config.codec + ': ' + (failure ?? error));
    }
  };
  return config;
}

await inBrowser(async ({send, evaluate, delay}) => {
  // A driver timeout also bounds a stalled browser process or a missing dequeue.
  async function run(label, expression, ms = 30000) {
    let timer;
    try {
      return await Promise.race([evaluate(expression), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(label + ' timed out')), ms);
      })]);
    } catch (err) { throw Error(label + ': ' + err.message, {cause: err}); }
    finally { clearTimeout(timer); }
  }
  async function open(url, test) {
    const result = await send('Page.navigate', {url: url.href});
    if (result.errorText) throw Error(result.errorText);
    for (let i = 0; i < 250; i++) {
      await delay(80);
      if (await evaluate('location.href===' + JSON.stringify(url.href) + ' && !!(' + test + ')')
          .catch(() => false)) return;
    }
    throw Error('Timed out opening ' + url.href + ' (' + test + ')');
  }
  await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
  await open(page, 'window.winterReady');
  await run('Preview initialization', 'Promise.resolve(window.winterReady).then(()=>typeof window.renderWinter==="function")')
    .then(ready => assert.ok(ready, 'renderWinter is missing'));

  assert.equal(await evaluate('document.querySelector("#film").dataset.rig'),'3d');
  if (args.includes('--frames-only')) {
    const times = (args.find(arg => arg.startsWith('--times='))?.slice(8) ?? '0,1.74,1.83,1.96,16').split(',').map(Number);
    const folder = new URL(uhd?'frames-4k/':'frames/', import.meta.url);
    mkdirSync(folder, {recursive: true});
    for (const t of times) {
      assert.ok(Number.isFinite(t) && t >= 0 && t <= seconds, 'Time must be between 0 and 16 s');
      const uri = await run('PNG at ' + t, 'window.renderWinter(' + [t,width,height,JSON.stringify(focus)].join(',') + ').toDataURL("image/png")');
      assert.ok(uri.startsWith('data:image/png;base64,'), 'Invalid PNG');
      const png = Buffer.from(uri.split(',')[1], 'base64');
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width,height]);
      const target = new URL((focus==='face'?'face-':focus ? 'focus-' : 'full-') + t.toFixed(3) + '.png', folder);
      writeFileSync(target, png);
      console.log(fileURLToPath(target));
    }
    return;
  }

  const options = JSON.stringify({width, height, fps, focus});
  const config = await run('Encoder setup', '(' + configureWinterEncoder.toString() + ')(' + options + ')');
  console.log(config.codec, config.hardwareAcceleration, width + 'x' + height, fps + ' fps');
  const track = {width, height, fps, frames: []};
  for (let start = 0; start < seconds * fps; start += group) {
    const last = start + group === seconds * fps;
    const data = await run('Frames ' + start + '–' + (start + group - 1),
      'window.encodeWinterGroup(' + [start,group,last].join(',') + ')', 180000);
    track.description ??= data.description;
    assert.equal(data.description, track.description);
    track.frames.push(...data.frames);
    console.log('Encoded ' + track.frames.length + '/' + fps * seconds);
  }
  assert.equal(track.frames.length, fps * seconds);
  const bytes = mp4(track);
  const temp = new URL('.winter-' + process.pid + '-' + Date.now() + '.mp4', movie);
  writeFileSync(temp, bytes, {flag: 'wx'});
  try {
    await open(temp, 'document.querySelector("video")?.readyState >= 2');
    const info = await run('MP4 metadata', '(()=>{const v=document.querySelector("video");v.pause();return [v.videoWidth,v.videoHeight,v.duration,v.error?.code??0]})()');
    assert.deepEqual(info, [width, height, seconds, 0]);
    for (const time of [.35, 1.83, 5.98, 11.05, 14.30, 15.96]) {
      const ok = await run('Decode at ' + time, 'new Promise(resolve=>{const v=document.querySelector("video");v.onseeked=()=>resolve(v.readyState>=2&&!v.error);v.onerror=()=>resolve(false);v.currentTime=' + time + '})');
      assert.ok(ok, 'Decode failed at ' + time);
    }
    await run('Release video', '(()=>{const v=document.querySelector("video");v.removeAttribute("src");v.load();return true})()');
    await send('Page.navigate', {url:'about:blank'});
    await delay(200);
    await rename(temp, movie);
    console.log('Verified', fileURLToPath(movie), bytes.length + ' bytes, 16 s, 480 frames');
  } finally {
    if (existsSync(temp)) await unlink(temp);
  }
});
