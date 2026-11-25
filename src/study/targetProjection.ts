import type { DisplayPolicy, ImageGeometry, Point, StudyCase, StudyImage, Target } from './contract.ts'

export const PROJECTION_VERSION='nearest-slice-v1' as const

export const TIE_MM=1e-9

export const EDGE_PX=1e-8
export interface SliceProjection {
  imageId:string

  index:number

  distanceMm:number

  pointPx:Point

  inside:boolean
}
type Vec=[number,number,number]
const sub=(a:Vec,b:Vec):Vec=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a:Vec,b:Vec):Vec=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const usable=(g:ImageGeometry|null|undefined):g is ImageGeometry=>Boolean(g)&&g!.geometryStatus!=='unavailable'&&g!.pixelToPatient.length===16&&g!.pixelToPatient.every(Number.isFinite)
function plane(g:ImageGeometry) {
  const m=g.pixelToPatient,u:Vec=[m[0],m[4],m[8]],v:Vec=[m[1],m[5],m[9]],o:Vec=[m[3],m[7],m[11]],n=cross(u,v),length=Math.hypot(...n)
  return length>1e-12?{u,v,o,n:n.map(x=>x/length) as Vec}:null
}

export function patientPoint(g:ImageGeometry,p:Point):Vec {
  const m=g.pixelToPatient
  return [m[0]*p[0]+m[1]*p[1]+m[3],m[4]*p[0]+m[5]*p[1]+m[7],m[8]*p[0]+m[9]*p[1]+m[11]]
}

export function projectOnto(g:ImageGeometry,point:Vec):{signedMm:number;pointPx:Point}|null {
  const f=plane(g)
  if(!f)return null
  const signedMm=dot(f.n,sub(point,f.o)),w=sub(sub(point,f.n.map(x=>x*signedMm) as Vec),f.o)

  const uu=dot(f.u,f.u),uv=dot(f.u,f.v),vv=dot(f.v,f.v),bu=dot(f.u,w),bv=dot(f.v,w),det=uu*vv-uv*uv
  if(!(Math.abs(det)>1e-18))return null
  return {signedMm,pointPx:[(bu*vv-bv*uv)/det,(bv*uu-bu*uv)/det]}
}
const viewClass=(image:Pick<StudyImage,'viewKind'>)=>image.viewKind==='SAX'

export function targetProjections(c:Pick<StudyCase,'images'>,target:Pick<Target,'carryingImageId'|'pointPx'>,maxMm?:number):Map<string,SliceProjection> {
  const result=new Map<string,SliceProjection>()
  const carrying=c.images.find(im=>im.imageId===target.carryingImageId)
  if(!carrying||!usable(carrying.geometry)||!plane(carrying.geometry))return result
  const point=patientPoint(carrying.geometry,target.pointPx),frame=carrying.geometry.frameId
  const stacks=new Map<string,StudyImage[]>()
  for(const im of c.images) if(viewClass(im)!==viewClass(carrying)) stacks.set(im.stackId,[...stacks.get(im.stackId)??[],im])
  for(const [stackId,images] of stacks) {
    const sorted=images.toSorted((a,b)=>a.stackOrder-b.stackOrder)
    if(!sorted.every(im=>usable(im.geometry)&&im.geometry.frameId===frame))continue
    let best:SliceProjection|null=null,failed=false
    for(const [index,im] of sorted.entries()) {
      const p=projectOnto(im.geometry!,point)
      if(!p){failed=true;break}
      const distanceMm=Math.abs(p.signedMm)
      if(best&&distanceMm>=best.distanceMm-TIE_MM)continue
      const [x,y]=p.pointPx

      best={imageId:im.imageId,index,distanceMm,pointPx:p.pointPx,inside:x>=-EDGE_PX&&y>=-EDGE_PX&&x<=im.widthPx-1+EDGE_PX&&y<=im.heightPx-1+EDGE_PX}
    }
    if(failed||!best||maxMm!==undefined&&best.distanceMm>maxMm)continue
    result.set(stackId,best)
  }
  return result
}

export function policyProjections(policy:DisplayPolicy,c:Pick<StudyCase,'images'>,target:Pick<Target,'carryingImageId'|'pointPx'>|undefined) {
  return policy.targetProjection===PROJECTION_VERSION&&target?targetProjections(c,target,policy.targetProjectionMaxMm):new Map<string,SliceProjection>()
}

export function distanceLabel(mm:number) {
  if(mm<.05)return 'On this slice'
  return `${mm<9.95?mm.toFixed(1):Math.round(mm).toFixed(0)} mm from this slice`
}
