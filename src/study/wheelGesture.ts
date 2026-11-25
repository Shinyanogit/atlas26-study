const SLICE_WHEEL_PX=60
const NOTCH_PX=40
const NOTCH_GAP_MS=25
const PAUSE_MS=200
const STEP_GAP_MS=150
export interface WheelGesture {dir:number;last:number;lastStep:number;prev:number;trough:number;travel:number;armed:boolean;falling:boolean;trackpad:boolean}
export const wheelGesture=():WheelGesture=>({dir:0,last:-Infinity,lastStep:-Infinity,prev:0,trough:0,travel:0,armed:true,falling:false,trackpad:false})

export function wheelStep(g:WheelGesture,deltaY:number,deltaMode:number,now:number):number {
  const px=deltaY*(deltaMode===1?16:deltaMode===2?400:1),dir=Math.sign(px),abs=Math.abs(px),gap=now-g.last
  if(!dir)return 0
  if(gap>PAUSE_MS||dir!==g.dir)Object.assign(g,wheelGesture(),{dir})
  g.last=now
  if(deltaMode!==0||(!g.trackpad&&abs>=NOTCH_PX&&gap>=NOTCH_GAP_MS)){Object.assign(g,{prev:abs,travel:0,armed:false,falling:false,lastStep:now});return dir}
  g.trackpad=true
  if(abs<g.prev){g.trough=g.falling?Math.min(g.trough,abs):abs;g.falling=true}
  else if(g.falling&&abs>=Math.max(g.trough*1.5,g.trough+2)){g.falling=false;g.armed=true}
  g.prev=abs

  if(g.falling&&!g.armed)return 0
  g.travel+=abs
  if(g.travel<SLICE_WHEEL_PX)return 0
  if(now-g.lastStep<STEP_GAP_MS){g.travel=SLICE_WHEEL_PX;return 0}
  Object.assign(g,{travel:g.travel%SLICE_WHEEL_PX,armed:false,lastStep:now})
  return dir
}
