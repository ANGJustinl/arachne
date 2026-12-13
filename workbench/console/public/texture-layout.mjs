export const sizes=[512,1024,2048,4096];
export const sizeLabel=n=>n===512?'512':n/1024+'K';
export function textureLayout(doc,name){
  const layouts=doc?.paint?.textureLayout;
  return layouts&&Object.hasOwn(layouts,name)?layouts[name]:{size:4096,tiles:[]};
}
export function tileFiles(files){
  const seen=new Set();
  return files.map(file=>{
    const matches=[...file.name.matchAll(/(?:^|[^0-9])(1[0-9]{3})(?=[^0-9]|$)/g)];
    const n=+matches.at(-1)?.[1];
    if(!n||n<1001||n>1999)throw Error('文件名需含 UDIM 编号，例如 BaseColor.1001.png');
    if(seen.has(n))throw Error('重复的瓦片编号 · '+n);
    seen.add(n);return n;
  });
}
export function udimAt(u,v){
  // glTF texture coordinates start at the top left of the first tile.
  const x=Math.floor(u),y=Math.floor(1-v);
  return x<0||x>9||y<0||y*10+x>998?null:{number:1001+x+y*10,u:u-x,v:v+y};
}
export const assetPath=(id,asset)=>'/api/projects/'+id+'/paint/assets/'+asset;
export async function readTile(id,asset,signal,preview=false){
  const r=await fetch(assetPath(id,asset)+(preview?'/preview':''),{signal});
  if(!r.ok)throw Error('无法读取 UDIM 贴图');
  return r.blob();
}
export function proxySize(side,limit,projected){
  const cap=Math.min(side,limit);
  if(cap<=512)return cap;
  return Math.min(cap,projected>1800?2048:projected>680?1024:512);
}
