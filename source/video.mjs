// One silent H.264 track with constant frame rate and no reordered samples.
import { Buffer as B } from 'node:buffer';

const bytes = (...a) => B.from(a);
const u32 = (...a) => {
  const b = B.alloc(4*a.length);
  a.forEach((n,i) => b.writeUInt32BE(n>>>0,i*4));
  return b;
};
const u16 = (...a) => {
  const b = B.alloc(2*a.length);
  a.forEach((n,i) => b.writeUInt16BE(n,i*2));
  return b;
};
const str = s => B.from(s,'ascii');
const pack = (type,...chunks) => {
  const data = B.concat(chunks);
  return B.concat([u32(8 + data.length),str(type),data]);
};
const full = (type,flags,...chunks) => pack(type,u32(flags),...chunks);
const matrix = u32(65536,0,0, 0,65536,0, 0,0,1073741824);

export function mp4({width,height,fps,description,frames}) {
  if(!description || !frames[0]?.key) throw Error('Missing AVC configuration');
  const count = frames.length;
  const scale = fps * 1000, duration = count * 1000;
  const ftyp = pack('ftyp',str('isom'),u32(512),str('isomiso2avc1mp41'));
  const avc = pack('avc1',B.alloc(6),u16(1),B.alloc(16),u16(width,height),
    u32(72<<16,72<<16,0),u16(1),B.alloc(32),u16(24,65535),
    pack('avcC', B.from(description,'base64')));
  const keys = frames.flatMap((f, i) => f.key ? [i+1] : []);
  const samples = frames.map((f,i) => {
    if (f.timestamp !== Math.round(1e6*i/fps)) throw Error('Unexpected timestamp '+f.timestamp);
    return B.from(f.data, 'base64');
  });
  const table = offset => pack('stbl',
    full('stsd',0,u32(1),avc),
    full('stts',0,u32(1,count,1000)),
    full('stss',0,u32(keys.length,...keys)),
    full('stsc',0,u32(1,1,count,1)),
    full('stsz',0,u32(0,count,...samples.map(s=>s.length))),
    full('stco',0,u32(1,offset)));
  const data = pack('dinf',full('dref',0,u32(1),full('url ',1)));
  const video = offset => pack('minf',full('vmhd',1,B.alloc(8)),data,table(offset));
  const media = offset => pack('mdia',
    full('mdhd',0,u32(0,0,scale,duration),u16(0x55c4,0)),
    full('hdlr',0,u32(0),str('vide'),B.alloc(12),str('VideoHandler'),bytes(0)),
    video(offset));
  const track = offset => pack('trak',
    full('tkhd',7,u32(0,0,1,0,duration),B.alloc(16),matrix,u32(width<<16,height<<16)),
    media(offset));
  const movie = offset => pack('moov',
    full('mvhd',0,u32(0,0,scale,duration,65536),u16(256),B.alloc(10),matrix,B.alloc(24),u32(2)),
    track(offset));
  const offset = ftyp.length + movie(0).length + 8;
  return B.concat([ftyp,movie(offset),pack('mdat',...samples)]);
}
