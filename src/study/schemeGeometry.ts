import {
  ACTIVE_RV_SEGMENT_DISPLAY_PALETTE,
  ACTIVE_SEGMENT_DISPLAY_PALETTE,
  RV_SEGMENT_DICTIONARY,
  SEGMENT_DICTIONARY,
} from '../parcel/segmentDictionary.generated'
import { WALL_DISPLAY_COLORS } from '../parcel/wallDisplayColors'

export type Wall='R'|'S'|'L'
export type SchemeCell={id:number;wall:Wall|null;points:string;x:number;y:number}
export const SCHEME_VIEWBOX='0 20 960 490'
export const OUTLINES:Record<Wall,string>={
  R:'M 84,60 L 324,60 L 354,172 C 360,240 350,300 322,338 C 300,368 272,390 246.5,390 C 212,390 170,366 144,330 C 108,282 86,200 84,60 Z',
  S:'M 480,60 L 620,60 L 620,296 C 620,342 592,368 550,368 C 508,368 480,342 480,296 Z',
  L:'M 670,60 L 950,60 C 951,190 948,290 938,350 C 926,420 884,456 810,456 C 736,456 694,420 682,350 C 672,290 669,190 670,60 Z',
}

export const SCHEME_CELLS:SchemeCell[]=[
  {id:211,wall:'R',points:'20,60 164,60 189,160 20,160',x:131,y:110},
  {id:212,wall:'R',points:'164,60 244,60 269,160 189,160',x:216,y:110},
  {id:213,wall:'R',points:'244,60 400,60 400,160 269,160',x:297,y:110},
  {id:214,wall:null,points:'324,60 354,172 440.9,148.7 410.9,36.7',x:382,y:104},
  {id:221,wall:'R',points:'20,160 189,160 214,260 20,260',x:150,y:210},
  {id:222,wall:'R',points:'189,160 269,160 294,260 214,260',x:241,y:210},
  {id:223,wall:'R',points:'269,160 400,160 400,260 294,260',x:318,y:210},
  {id:231,wall:'R',points:'20,260 214,260 246.5,390 246.5,440 20,440',x:181,y:312},
  {id:232,wall:'R',points:'214,260 400,260 400,440 246.5,440 246.5,390',x:282,y:312},
  {id:312,wall:'S',points:'460,60 550,60 550,160 460,160',x:515,y:110},
  {id:311,wall:'S',points:'550,60 640,60 640,160 550,160',x:585,y:110},
  {id:322,wall:'S',points:'460,160 550,160 550,260 460,260',x:515,y:210},
  {id:321,wall:'S',points:'550,160 640,160 640,260 550,260',x:585,y:210},
  {id:331,wall:'S',points:'460,260 640,260 640,420 460,420',x:550,y:310},
  {id:114,wall:'L',points:'640,60 740,60 744,160 640,160',x:706,y:110},
  {id:113,wall:'L',points:'740,60 810,60 810,160 744,160',x:776,y:110},
  {id:112,wall:'L',points:'810,60 880,60 876,160 810,160',x:844,y:110},
  {id:111,wall:'L',points:'880,60 980,60 980,160 876,160',x:914,y:110},
  {id:124,wall:'L',points:'640,160 744,160 748,260 640,260',x:709,y:210},
  {id:123,wall:'L',points:'744,160 810,160 810,260 748,260',x:778,y:210},
  {id:122,wall:'L',points:'810,160 876,160 872,260 810,260',x:842,y:210},
  {id:121,wall:'L',points:'876,160 980,160 980,260 872,260',x:912,y:210},
  {id:133,wall:'L',points:'640,260 748,260 752,360 640,360',x:713,y:310},
  {id:132,wall:'L',points:'748,260 872,260 868,360 752,360',x:810,y:310},
  {id:131,wall:'L',points:'872,260 980,260 980,360 868,360',x:907,y:310},
  {id:141,wall:'L',points:'640,360 980,360 980,480 640,480',x:810,y:404},
]
export const SEAMS:Record<Wall,string[]>={
  R:['M 164,60 L 246.5,390','M 244,60 L 294,260','M 20,160 L 400,160','M 20,260 L 400,260'],
  S:['M 550,60 L 550,260','M 460,160 L 640,160','M 460,260 L 640,260'],
  L:['M 740,60 L 752,360','M 810,60 L 810,260','M 880,60 L 868,360','M 640,160 L 980,160','M 640,260 L 980,260','M 640,360 L 980,360'],
}
export const LEVELS=[{letter:'B',rest:'asal',y:110},{letter:'M',rest:'id',y:210},{letter:'A',rest:'pical',y:310}]

export const VALVES=[{text:'TV',x:204,y:38},{text:'PV',x:456,y:88},{text:'AV / MV',x:810,y:38}]
export const TITLES=[
  {letter:'R',rest:'V free wall',x:215,hue:WALL_DISPLAY_COLORS.rvfw},
  {letter:'S',rest:'eptum',x:550,hue:WALL_DISPLAY_COLORS.ivs},
  {letter:'L',rest:'V free wall',x:810,hue:WALL_DISPLAY_COLORS.lvfw},
]
export const TITLE_Y=490

export const SCHEME_COLORS=new Map<number,string>([
  ...SEGMENT_DICTIONARY.map(entry=>[entry.id,entry.displayColors[ACTIVE_SEGMENT_DISPLAY_PALETTE]] as const),
  ...RV_SEGMENT_DICTIONARY.map(entry=>[entry.id,entry.displayColors[ACTIVE_RV_SEGMENT_DISPLAY_PALETTE]] as const),
])
const luminance=(hex:string)=>{
  const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4)
  return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
}

export const labelInk=(fill:string)=>{const l=luminance(fill);return (l+0.05)/0.05>=1.05/(l+0.05)?'#000000':'#FFFFFF'}
