export function nextViewerPath(search:string,origin:string):string|null {
  const value=new URLSearchParams(search).get('next')
  if(!value||!/^\/viewer\/[\w\-./]*$/.test(value)||value.includes('..')||value.includes('//'))return null
  let url:URL
  try{url=new URL(value,origin)}catch{return null}
  return url.origin===origin&&url.pathname.startsWith('/viewer/')&&!url.search&&!url.hash?url.pathname:null
}

export const viewerHop={go:(path:string)=>window.location.replace(path)}
