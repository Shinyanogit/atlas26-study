import type { OverlayPoint } from './privateKey'

export const OVERLAY_FONT_PX=10
const charWidth=OVERLAY_FONT_PX*.62

const markerBox=(p:OverlayPoint)=>[p[0]-9,p[1]-21,p[0]+24,p[1]+9] as const
export function polylinePoints(line:readonly OverlayPoint[]) {return line.map(p=>`${p[0]},${p[1]}`).join(' ')}

export function overlayLabelPosition(anchor:OverlayPoint,name:string,marker:OverlayPoint|null):OverlayPoint {
  if(!marker) return anchor
  const halfWidth=name.length*charWidth/2+1,halfHeight=OVERLAY_FONT_PX/2+1,[x0,y0,x1,y1]=markerBox(marker)
  const free=([x,y]:OverlayPoint)=>x+halfWidth<=x0||x-halfWidth>=x1||y+halfHeight<=y0||y-halfHeight>=y1
  for(const step of [0,1,2,3,4,5,6]) {
    const dy=step*(OVERLAY_FONT_PX+2),dx=step*(halfWidth+4)
    const candidates:OverlayPoint[]=step?[[anchor[0],anchor[1]+dy],[anchor[0],anchor[1]-dy],[anchor[0]+dx,anchor[1]],[anchor[0]-dx,anchor[1]]]:[anchor]
    const found=candidates.find(free)
    if(found) return found
  }
  return [anchor[0],y1+halfHeight]
}
