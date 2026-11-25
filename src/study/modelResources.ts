export const loadTeachingScene=()=>import('../scene/AtlasScene').then(module=>({default:module.AtlasScene}))
export function warmTeachingModel() {
  void import('@zip.js/zip.js').catch(()=>{})
  void loadTeachingScene().catch(()=>{})
}
