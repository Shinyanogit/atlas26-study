const KEY='atlas26.study.testTipsSeen'

export function testTipsSeen(attemptId:string) {
  try {return globalThis.localStorage?.getItem(KEY)===attemptId} catch {return false}
}
export function markTestTipsSeen(attemptId:string) {
  try {globalThis.localStorage?.setItem(KEY,attemptId)} catch {}
}
