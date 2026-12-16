type Track={canvas:HTMLCanvasElement;video:MediaRecorder;stream:MediaStream;parts:Blob[]}
const clips=new Map<string,Track>();
export const recorder={
 start(key:string){
  const canvas=document.createElement('canvas');canvas.width=960;canvas.height=600;
  const stream=canvas.captureStream(5);
  const video=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:1400000}),parts:Blob[]=[];
  video.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};video.start(500);clips.set(key,{canvas,video,stream,parts});return true;
 },
 async frame(key:string,data:string){
  const recording=clips.get(key);if(!recording||!data.startsWith('data:image/'))return false;
  const image=new Image();image.src=data;await image.decode();const {canvas}=recording,ctx=canvas.getContext('2d')!;
  const k=Math.min(canvas.width/image.width,canvas.height/image.height);ctx.fillStyle='#16181d';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,(canvas.width-image.width*k)/2,(canvas.height-image.height*k)/2,image.width*k,image.height*k);return true;
 },
 async stop(key:string){
  const r=clips.get(key);if(!r)return new Uint8Array();clips.delete(key);
  await new Promise<void>((resolve,reject)=>{r.video.onstop=()=>resolve();r.video.onerror=()=>reject(new Error('Recording error'));r.video.stop()});
  r.stream.getTracks().forEach(t=>t.stop());return new Uint8Array(await new Blob(r.parts,{type:'video/webm'}).arrayBuffer());
 }
};
