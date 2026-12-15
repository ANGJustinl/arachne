import test from 'node:test';
import assert from 'node:assert/strict';
import {bandRows,pbrStride,readMaterialBands} from '../public/material-frame.mjs';
import {channelSpecs,paintChannels,textureInk,textureLabel} from '../public/paint-channels.mjs';

test('UDIM colors and grayscale values follow the live PBR channel catalog',()=>{
  assert.equal(textureLabel('color'),'底色');
  assert.equal(textureLabel('alpha'),'不透明度');
  assert.equal(textureInk('roughness','#25ab78'),'#252525');
  for(const key of ['color','normal','emission'])assert.equal(textureInk(key,'#25ab78'),'#25ab78');
  const layout=paintChannels.map(key=>channelSpecs[key].offset);
  assert.deepEqual(layout,[0,3,4,6,9,10,13,14]); // offset 5 is reserved for UV status
  assert.equal(channelSpecs.ao.offset+1,pbrStride);
});

function input(...chunks){
  return new ReadableStream({start(controller){
    for(const chunk of chunks)controller.enqueue(chunk);
    controller.close();
  }});
}

test('PBR reads reuse one band across partial texels and multi-band chunks',async()=>{
  const side=bandRows*3;
  const frame=Uint8Array.from({length:side*side*pbrStride},(_,i)=>i%251);
  const stream=input(frame.subarray(0,7),frame.subarray(7,frame.length-1),frame.subarray(-1));
  const rows=[],progress=[];
  let buffer;
  await readMaterialBands(stream,side,pbrStride,(band,top)=>{
    buffer??=band;
    assert.equal(band,buffer);
    rows.push(top);
    const start=top*side*pbrStride;
    assert.deepEqual(band,frame.subarray(start,start+band.length));
  },percent=>progress.push(percent));
  assert.deepEqual(rows,[0,bandRows,2*bandRows]);
  assert.equal(progress.at(-1),100);
  assert.equal(stream.locked,false);
});

test('bad frame sizes and failed band consumers release their stream',async()=>{
  const size=bandRows*bandRows*pbrStride;
  for(const delta of [-1,1]){
    const stream=input(new Uint8Array(size+delta));
    await assert.rejects(readMaterialBands(stream,bandRows,pbrStride,()=>assert.fail()),delta<0?/不完整/:/尺寸无效/);
    assert.equal(stream.locked,false);
  }
  let cancelled=false;
  const stream=new ReadableStream({
    start(controller){controller.enqueue(new Uint8Array(size));},
    cancel(){cancelled=true;}
  });
  await assert.rejects(readMaterialBands(stream,bandRows,pbrStride,()=>{throw Error('write failed');}),/write failed/);
  assert.ok(cancelled);
  assert.equal(stream.locked,false);
});
