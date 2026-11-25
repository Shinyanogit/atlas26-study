import { createContext } from 'react'

export const SliceDemandContext=createContext<(assetId:string)=>void>(()=>{})
