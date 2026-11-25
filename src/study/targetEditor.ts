import type { Point, StudyCase, StudyImage } from './contract'
import type { ImageOverlay } from './privateKey'
export interface ProposalPoint {carryingImageId:string;pointPx:Point;note:string}
export interface TargetProposal {
  proposalId:string;setId:string;setVersion:string;targetId:string;attemptId:string;displayName:string;createdAt:string
  action:'save'|'withdraw';carryingImageId:string|null;pointPx:Point|null;note:string
}

export function placementReason(c:StudyCase,image:StudyImage) {
  return c.status!=='ready'||!c.images.some(i=>i.imageId===image.imageId)||!image.geometry||image.geometry.geometryStatus==='unavailable'?'No geometry':null
}
export const pointInside=(p:Point,image:Pick<StudyImage,'widthPx'|'heightPx'>)=>p.every(Number.isFinite)&&p[0]>=0&&p[0]<image.widthPx&&p[1]>=0&&p[1]<image.heightPx

export function screenToPixel(x:number,y:number,m:{a:number;b:number;c:number;d:number;e:number;f:number}):Point {
  const det=m.a*m.d-m.b*m.c,dx=x-m.e,dy=y-m.f
  return [(m.d*dx-m.c*dy)/det,(-m.b*dx+m.a*dy)/det]
}
export function outlineHint(image:StudyImage|undefined,point:Point,overlay:ImageOverlay|null|undefined) {
  if(!image?.geometry||image.geometry.geometryStatus==='unavailable'||!overlay||overlay.imageId!==image.imageId||!overlay.regions.length)return null
  const m=image.geometry.pixelToPatient
  const vec=([c,r]:Point)=>[c*m[0]+r*m[1],c*m[4]+r*m[5],c*m[8]+r*m[9]]
  const dot=(a:number[],b:number[])=>a.reduce((sum,n,i)=>sum+n*b[i],0)
  const distances=overlay.regions.map(region=>{
    let distance=Infinity
    for(const line of region.polylines)for(let i=1;i<line.length;i++) {
      const a=line[i-1],b=line[i],v=vec([b[0]-a[0],b[1]-a[1]]),w=vec([point[0]-a[0],point[1]-a[1]])
      const t=Math.max(0,Math.min(1,dot(w,v)/(dot(v,v)||1)))
      distance=Math.min(distance,Math.hypot(...w.map((n,j)=>n-t*v[j])))
    }
    return {regionId:region.regionId,name:region.name,distance}
  }).sort((a,b)=>a.distance-b.distance||a.regionId-b.regionId)
  const nearest=distances[0],other=distances.find(d=>d.regionId!==nearest.regionId)
  return {name:nearest.name,differentName:other?.name??null,distanceMm:other?.distance??null}
}
