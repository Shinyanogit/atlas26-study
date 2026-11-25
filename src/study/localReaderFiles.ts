import { pickDirectory } from '../localFiles/catalog'
import type { DirectoryHandle } from '../localFiles/catalog'
import { guardString, loadReaderSet, parseReaderSet, ReaderSetError } from './readerSet'
export async function readerFiles(files:File[]) {
  for(const f of files) guardString(f.webkitRelativePath||f.name)
  const manifests=files.filter(f=>f.name==='set.json')
  if(manifests.length!==1) throw new ReaderSetError('SHAPE','Select one set.json and its PNG images')
  const manifest=await manifests[0].text(),set=parseReaderSet(manifest),mapped=new Map<string,Blob>()
  const root=(manifests[0].webkitRelativePath??'').replace(/set\.json$/,'')
  for(const im of set.cases.flatMap(c=>c.images)) {
    const exact=files.filter(f=>f.webkitRelativePath&&f.webkitRelativePath===root+im.assetId)
    const matches=exact.length?exact:files.filter(f=>!f.webkitRelativePath&&f.name===im.assetId.split('/').at(-1))
    if(matches.length>1) throw new ReaderSetError('DUPLICATE_ID','Ambiguous filenames; use the directory picker')
    if(matches[0]) mapped.set(im.assetId,matches[0])
  }
  return loadReaderSet(manifest,mapped)
}
export async function readerDirectory() {
  const root=await pickDirectory(),files=new Map<string,File>()
  async function walk(dir:DirectoryHandle,prefix='') {
    for await(const entry of dir.values()) {
      if(entry.name.startsWith('.')) continue
      const path=prefix+entry.name
      if(entry.kind==='directory') await walk(entry,path+'/')
      else {guardString(path);files.set(path,await entry.getFile())}
    }
  }
  await walk(root)
  const manifest=files.get('set.json')
  if(!manifest) throw new ReaderSetError('SHAPE','Choose the folder containing set.json')
  return loadReaderSet(await manifest.text(),files)
}
