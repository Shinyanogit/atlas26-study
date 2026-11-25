import * as THREE from 'three'
import {
  WALL_REGION_DICTIONARY_SLOT_COUNT,
  WALL_REGION_PALETTE_WIDTH,
  WALL_REGION_RESERVED_SLOTS,
} from '../parcel/wallPalette'

export const WALL_REGION_MODE_CATEGORICAL = 1

export interface WallParcelUniforms {
  wallRegionPalette: THREE.IUniform<THREE.DataTexture>
  wallRegionMode: THREE.IUniform<number>
  wallRegionPaletteLayout: THREE.IUniform<THREE.Vector4>
}

export interface WallParcelUniformRef {
  readonly current: WallParcelUniforms | null
}

export type WallMaterialShaderVariant = {
  key: string
  onBeforeCompile?: (shader: THREE.WebGLProgramParametersWithUniforms) => void
  customProgramCacheKey: () => string
}

const wallProgramCacheKeys = {
  plain: () => 'wall-r185:parcel=0:cut=0',
  cut: () => 'wall-r185:parcel=0:cut=1',
  parcel: () => 'wall-r185:parcel=1:cut=0:palette-srgb-decode=1',
  parcelCut: () => 'wall-r185:parcel=1:cut=1:palette-srgb-decode=1',
} as const

function replaceShaderChunk(source: string, anchor: string, replacement: string): string {
  const first = source.indexOf(anchor)
  if (first === -1) throw new Error(`Wall material shader anchor missing: ${anchor}`)
  if (source.indexOf(anchor, first + anchor.length) !== -1) {
    throw new Error(`Wall material shader anchor is not unique: ${anchor}`)
  }
  return `${source.slice(0, first)}${replacement}${source.slice(first + anchor.length)}`
}

export function createWallParcelUniforms(palette: THREE.DataTexture): WallParcelUniforms {
  return {
    wallRegionPalette: { value: palette },
    wallRegionMode: { value: WALL_REGION_MODE_CATEGORICAL },
    wallRegionPaletteLayout: {
      value: new THREE.Vector4(
        WALL_REGION_DICTIONARY_SLOT_COUNT,
        WALL_REGION_RESERVED_SLOTS.orphan,
        WALL_REGION_RESERVED_SLOTS.hover,
        WALL_REGION_PALETTE_WIDTH,
      ),
    },
  }
}

function addWallParcelColor(
  shader: THREE.WebGLProgramParametersWithUniforms,
  uniformsRef: WallParcelUniformRef,
) {
  const uniforms = uniformsRef.current
  if (!uniforms) throw new Error('Wall parcel shader compiled without live palette uniforms')

  shader.uniforms.wallRegionPalette = uniforms.wallRegionPalette
  shader.uniforms.wallRegionMode = uniforms.wallRegionMode
  shader.uniforms.wallRegionPaletteLayout = uniforms.wallRegionPaletteLayout

  shader.vertexShader = replaceShaderChunk(
    shader.vertexShader,
    '#include <common>',
    `#include <common>
attribute float regionSlot;
varying float vWallRegionSlot;`,
  )
  shader.vertexShader = replaceShaderChunk(
    shader.vertexShader,
    '#include <begin_vertex>',
    `#include <begin_vertex>
vWallRegionSlot = regionSlot;`,
  )
  shader.fragmentShader = replaceShaderChunk(
    shader.fragmentShader,
    '#include <common>',
    `#include <common>
uniform sampler2D wallRegionPalette;
uniform float wallRegionMode;
uniform vec4 wallRegionPaletteLayout;
varying float vWallRegionSlot;`,
  )
  shader.fragmentShader = replaceShaderChunk(
    shader.fragmentShader,
    '#include <color_fragment>',
    `#include <color_fragment>
if (wallRegionMode > 0.5) {
  float wallRegionSlot = clamp(floor(vWallRegionSlot + 0.5), 0.0, wallRegionPaletteLayout.z);
  vec2 wallRegionUv = vec2((wallRegionSlot + 0.5) / wallRegionPaletteLayout.w, 0.5);
  vec4 wallRegionColor = texture2D(wallRegionPalette, wallRegionUv);
  wallRegionColor = sRGBTransferEOTF(wallRegionColor);
  if (wallRegionColor.a < 0.5) discard;
  diffuseColor = vec4(wallRegionColor.rgb, diffuseColor.a * wallRegionColor.a);
}`,
  )
}

export function tintWallBackfaces(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = replaceShaderChunk(
    shader.fragmentShader,
    '#include <opaque_fragment>',
    `if (!gl_FrontFacing) {
      outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.20, 0.32, 0.40), 0.72);
    }
    #include <opaque_fragment>`,
  )
}

export function wallMaterialShaderVariant(
  cutting: boolean,
  parcelUniforms?: WallParcelUniformRef,
): WallMaterialShaderVariant {
  const parcel = parcelUniforms !== undefined
  const parcelDimension = parcel ? 1 : 0
  const cutDimension = cutting ? 1 : 0
  const key = parcel
    ? `wall-material-parcel-${parcelDimension}-cut-${cutDimension}`
    : cutting ? 'wall-material-cutting-tinted' : 'wall-material-standard'
  const customProgramCacheKey = parcel
    ? cutting ? wallProgramCacheKeys.parcelCut : wallProgramCacheKeys.parcel
    : cutting ? wallProgramCacheKeys.cut : wallProgramCacheKeys.plain

  if (!parcel) {
    return cutting
      ? { key, customProgramCacheKey, onBeforeCompile: tintWallBackfaces }
      : { key, customProgramCacheKey }
  }

  return {
    key,
    customProgramCacheKey,
    onBeforeCompile: (shader) => {
      addWallParcelColor(shader, parcelUniforms)
      if (cutting) tintWallBackfaces(shader)
    },
  }
}
