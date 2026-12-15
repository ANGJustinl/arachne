// Shared with the Rust material packer. Both frames include a status byte at offset 5.
export const pbrStride=15;
export const bandRows=32;
export const validMaterialStride=stride=>stride===6||stride===pbrStride;

// Count decoded bytes, since the HTTP response can be compressed. Callers that
// already have a destination can copy each chunk directly into its final place.
export async function readFrameBytes(stream,length,write,progress){
  const reader=stream.getReader();
  let offset=0,last=-1;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(value.length>length-offset)throw Error('实时贴图尺寸无效');
      write(value,offset);
      offset+=value.length;
      if(progress){
        const step=Math.floor(offset*10/length);
        if(step!==last){last=step;progress(step*10);}
      }
    }
    if(offset!==length)throw Error('实时贴图接收不完整');
  }catch(error){
    await reader.cancel().catch(()=>{});
    throw error;
  }finally{reader.releaseLock();}
}

// A chunk may split a texel or span several bands. Consume the reusable buffer
// synchronously before the next band overwrites it.
export function readMaterialBands(stream,side,stride,consume,progress){
  if(!Number.isSafeInteger(side)||side<=0||side%bandRows||!validMaterialStride(stride))
    throw Error('实时贴图尺寸无效');
  const band=new Uint8Array(side*stride*bandRows);
  let used=0,top=0;
  return readFrameBytes(stream,side*side*stride,chunk=>{
    for(let i=0;i<chunk.length;){
      const count=Math.min(chunk.length-i,band.length-used);
      band.set(chunk.subarray(i,i+count),used);
      i+=count;used+=count;
      if(used===band.length){
        consume(band,top);
        used=0;top+=bandRows;
      }
    }
  },progress);
}
