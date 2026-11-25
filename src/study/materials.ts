import { pickDirectory, type DirectoryHandle } from '../localFiles/catalog'
import { readViewerFile } from '../viewerFile'
import { parseReaderSet } from './readerSet'
import { readerFiles } from './localReaderFiles'
import { teachingFiles, parseTeaching } from './teaching'

export async function materialsDirectory() {
  const root=await pickDirectory(),files:File[]=[]
  async function walk(dir:DirectoryHandle,prefix='') {
    for await(const entry of dir.values()) {
      if(entry.name.startsWith('.')) continue
      const path=prefix+entry.name
      if(entry.kind==='directory') await walk(entry,path+'/')
      else {const file=await entry.getFile();Object.defineProperty(file,'webkitRelativePath',{value:path});files.push(file)}
    }
  }
  await walk(root)
  return files
}
export async function loadMaterials(files:File[],progress:(value:string)=>void) {
  const lessons=files.filter(f=>f.name==='teaching.json'),models=files.filter(f=>f.name.toLowerCase().endsWith('.a26p'))
  if(lessons.length>1||models.length>1) throw new Error('Choose a folder with one teaching manifest and one model at most.')
  progress('Loading materials…')
  const sets=files.filter(f=>f.name==='set.json')
  if(sets.length>1)throw new Error('Choose one reader set.')
  let reader=null
  if(sets[0]) {
    const manifest=parseReaderSet(await sets[0].text()),root=(sets[0].webkitRelativePath||'').replace(/set\.json$/,'')
    const paths=manifest.cases.flatMap(c=>c.images.map(i=>root+i.assetId))
    reader=await readerFiles(files.filter(f=>f===sets[0]||(f.webkitRelativePath?paths.includes(f.webkitRelativePath):paths.some(path=>path.split('/').at(-1)===f.name))))
  }
  let teaching=null
  if(lessons[0]) {
    const manifest=parseTeaching(await lessons[0].text()),root=(lessons[0].webkitRelativePath||'').replace(/teaching\.json$/,'')
    const paths=manifest.sections.flatMap(s=>s.assets.map(a=>root+a.assetId))
    const subset=files.filter(f=>f===lessons[0]||(f.webkitRelativePath?paths.includes(f.webkitRelativePath):paths.some(path=>path.split('/').at(-1)===f.name)))
    teaching=await teachingFiles(subset)
  }
  progress('Opening 3D model…')
  const model=models[0]?await readViewerFile(models[0]):null
  if(!reader&&!teaching&&!model) throw new Error('No teaching.json, set.json or .a26p found.')
  return {reader,teaching,model}
}
