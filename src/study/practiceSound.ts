let context:AudioContext|null=null
const NOTES:Record<'correct'|'incorrect',readonly (readonly [hz:number,startS:number,lengthS:number])[]>={correct:[[660,0,.09],[880,.1,.14]],incorrect:[[220,0,.16]]}
export function playPracticeSound(correct:boolean):void {
  const Context=typeof AudioContext==='function'?AudioContext:null
  if(!Context)return
  try{
    context??=new Context()
    if(context.state==='suspended')context.resume().catch(()=>{})
    const at=context.currentTime,peak=correct?.06:.05
    for(const [hz,start,length] of NOTES[correct?'correct':'incorrect']){
      const osc=context.createOscillator(),gain=context.createGain()
      osc.type=correct?'sine':'triangle';osc.frequency.value=hz
      gain.gain.setValueAtTime(0,at+start);gain.gain.linearRampToValueAtTime(peak,at+start+.01);gain.gain.exponentialRampToValueAtTime(.0001,at+start+length)
      osc.connect(gain).connect(context.destination);osc.start(at+start);osc.stop(at+start+length+.02)
    }
  }catch{

  }
}
