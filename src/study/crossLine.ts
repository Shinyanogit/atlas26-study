import type { ImageGeometry, Point } from './contract'
export const NEAR_PARALLEL_SIN = 1e-6
export type CrossLineResult = {ok:true; segment:[Point,Point]} | {ok:false; reason:
  'different_frame' | 'non_finite' | 'degenerate_basis' | 'near_parallel' | 'same_plane' | 'outside_rectangle' | 'unavailable'}
type Vec = number[]
const dot = (a:Vec,b:Vec) => a.reduce((s,x,i) => s+x*b[i],0)
const cross = (a:Vec,b:Vec) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const norm = (a:Vec) => Math.hypot(...a)
function basis(g:ImageGeometry) {
  const t=g.pixelToPatient
  const u=[t[0],t[4],t[8]], v=[t[1],t[5],t[9]], o=[t[3],t[7],t[11]]
  const n=cross(u,v), length=norm(n)
  return {u,v,o,n:n.map(x=>x/length),valid:norm(u)>0 && norm(v)>0 && length/(norm(u)*norm(v))>1e-12}
}
export function crossLine(focus:ImageGeometry|null, reference:ImageGeometry|null, width:number, height:number):CrossLineResult {
  if (!focus || !reference || focus.geometryStatus==='unavailable' || reference.geometryStatus==='unavailable') return {ok:false,reason:'unavailable'}
  if (focus.frameId!==reference.frameId) return {ok:false,reason:'different_frame'}
  if (![focus,reference].every(g=>g.pixelToPatient.length===16 && g.pixelToPatient.every(Number.isFinite)) || ![width,height].every(Number.isFinite)) return {ok:false,reason:'non_finite'}
  const s=basis(focus), r=basis(reference)
  if (!s.valid || !r.valid) return {ok:false,reason:'degenerate_basis'}
  const separation=dot(s.n,r.o.map((x,i)=>x-s.o[i]))
  const sine=norm(cross(s.n,r.n))
  const scale=Math.max(norm(r.u)*width,norm(r.v)*height,norm(s.u),norm(s.v))
  if (sine<=NEAR_PARALLEL_SIN) return {ok:false,reason:sine<=1e-12 && Math.abs(separation)<=scale*1e-9?'same_plane':'near_parallel'}
  const a=dot(s.n,r.u), b=dot(s.n,r.v), d=separation
  const pts:Point[]=[]
  const add=(x:number,y:number)=>{
    if (Number.isFinite(x) && Number.isFinite(y) && x>=-1e-8 && x<=width-1+1e-8 && y>=-1e-8 && y<=height-1+1e-8) {
      const p:Point=[Math.max(0,Math.min(width-1,x)),Math.max(0,Math.min(height-1,y))]
      if (!pts.some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<1e-8)) pts.push(p)
    }
  }
  if (b!==0) {add(0,-d/b);add(width-1,(-d-a*(width-1))/b)}
  if (a!==0) {add(-d/a,0);add((-d-b*(height-1))/a,height-1)}
  return pts.length>=2?{ok:true,segment:[pts[0],pts[1]]}:{ok:false,reason:'outside_rectangle'}
}
export interface ViewTransform {zoom:number;pan:Point;dpr:number}
export function transformPoint(p:Point,v:ViewTransform):Point {
  return [(p[0]*v.zoom+v.pan[0])*v.dpr,(p[1]*v.zoom+v.pan[1])*v.dpr]
}
export function svgTransform(v:ViewTransform) {
  const o=transformPoint([0,0],v)
  return `matrix(${v.zoom*v.dpr} 0 0 ${v.zoom*v.dpr} ${o[0]} ${o[1]})`
}
