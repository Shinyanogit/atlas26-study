export const HEADLINE_MS=60000,LEARN_WAIT_MS=10000
export type LoadKind='learn'|'test'|'practice'|'other'
export type LoadFocus='learn'|'practice'|'test'
export function makeLoadQueue(now:()=>number=Date.now) {
  let active=0,testImages=0,shown:AbortSignal|undefined,focus:LoadFocus='learn',learnSeen=false,firstOther:number|undefined,timer:ReturnType<typeof setTimeout>|undefined
  type Job={priority:number;kind:LoadKind;signal?:AbortSignal;tag?:string;startedAt?:number;run:()=>void}
  const pending:Job[]=[],running=new Set<Job>()
  const rank=(job:Job)=>job.priority+(job.kind==='learn'&&shown&&job.signal!==shown?20:0)
  const isForeground=(job:Job)=>job.priority===0||(focus==='learn'?job.kind==='learn'&&(shown===undefined||job.signal===shown):focus==='practice'?job.kind==='practice':job.kind==='test')
  function drain() {
    pending.sort((a,b)=>rank(a)-rank(b))
    while(active<6) {
      const foreground=[...running,...pending].filter(isForeground),moment=now()
      if(!learnSeen&&firstOther!==undefined&&moment-firstOther>=LEARN_WAIT_MS)learnSeen=true
      const hold=foreground.length>0||(focus==='learn'&&!learnSeen)
      const headline=foreground.some(job=>(job.priority===1||job.priority===2)&&(job.startedAt===undefined||moment-job.startedAt<HEADLINE_MS))

      if(timer===undefined&&((!learnSeen&&firstOther!==undefined)||foreground.some(job=>job.startedAt!==undefined&&(job.priority===1||job.priority===2))))timer=setTimeout(()=>{timer=undefined;drain()},1000)
      const i=pending.findIndex(job=>(job.kind!=='test'||testImages<2)&&(!hold||isForeground(job)&&(!headline||job.priority<=2)))
      if(i<0)return
      pending.splice(i,1)[0].run()
    }
  }
  function enqueue<T>(priority:number,work:()=>Promise<T>,signal?:AbortSignal,kind:LoadKind='learn',tag?:string):Promise<T> {
    return new Promise((resolve,reject)=>{
      if(kind==='learn')learnSeen=true
      else if(firstOther===undefined&&priority>0)firstOther=now()
      const job:Job={priority,kind,signal,tag,run:()=>{
        active++;if(kind==='test')testImages++;running.add(job);job.startedAt=now()
        void (async()=>{signal?.throwIfAborted();return work()})().then(resolve,reject).finally(()=>{active--;if(kind==='test')testImages--;running.delete(job);drain()})
      }}
      pending.push(job)
      drain()
    })
  }
  return Object.assign(enqueue,{
    prioritize(signal:AbortSignal){shown=signal;learnSeen=true;queueMicrotask(drain)},
    focus(next:LoadFocus){focus=next;drain()},
    demand(tag:string){for(const job of pending)if(job.tag===tag&&job.priority>1)job.priority=1;drain()},

    reset(){shown=undefined;learnSeen=false;firstOther=undefined;if(timer!==undefined){clearTimeout(timer);timer=undefined}drain()},
  })
}
