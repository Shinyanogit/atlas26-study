import type { JsonValue, ShellGeometry, ShellKey } from '../types'

const encoder = new TextEncoder()
const prefixedDigestPattern = /^sha256:([0-9a-f]{64})$/

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto SHA-256 is unavailable in this browser.')
  const digest = await globalThis.crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function assertUnicodeScalarString(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 >= value.length) throw new Error('RFC 8785 rejects unpaired Unicode surrogates.')
      const next = value.charCodeAt(index + 1)
      if (next < 0xdc00 || next > 0xdfff) throw new Error('RFC 8785 rejects unpaired Unicode surrogates.')
      index += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new Error('RFC 8785 rejects unpaired Unicode surrogates.')
    }
  }
}

function canonicalize(value: JsonValue): string {
  if (value === null || typeof value === 'boolean') return String(value)
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('RFC 8785 rejects non-finite numbers.')
    return JSON.stringify(value)
  }
  if (typeof value === 'string') {
    assertUnicodeScalarString(value)
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalize(item)).join(',')}]`
  const members = Object.keys(value).sort().map((key) => {
    assertUnicodeScalarString(key)
    return `${JSON.stringify(key)}:${canonicalize(value[key])}`
  })
  return `{${members.join(',')}}`
}

export function canonicalizeJson(value: JsonValue): string {
  return canonicalize(value)
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0))
  let offset = 0
  parts.forEach((part) => {
    output.set(part, offset)
    offset += part.byteLength
  })
  return output
}

export class HashPreimage {
  readonly #parts: Uint8Array[] = []

  u32(value: number) {
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) throw new Error('U32 value is out of range.')
    const bytes = new Uint8Array(4)
    new DataView(bytes.buffer).setUint32(0, value, true)
    this.#parts.push(bytes)
    return this
  }

  u64(value: number) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('U64 value is out of range.')
    const bytes = new Uint8Array(8)
    new DataView(bytes.buffer).setBigUint64(0, BigInt(value), true)
    this.#parts.push(bytes)
    return this
  }

  token(value: string) {
    assertUnicodeScalarString(value)
    const bytes = encoder.encode(value)
    return this.u32(bytes.byteLength).raw(bytes)
  }

  blob(bytes: Uint8Array) {
    return this.u64(bytes.byteLength).raw(bytes)
  }

  digest(value: string) {
    const match = prefixedDigestPattern.exec(value)
    if (!match) throw new Error('Digest framing requires sha256: followed by 64 lowercase hex characters.')
    const bytes = new Uint8Array(32)
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Number.parseInt(match[1].slice(index * 2, index * 2 + 2), 16)
    }
    return this.raw(bytes)
  }

  raw(bytes: Uint8Array) {
    this.#parts.push(bytes)
    return this
  }

  bytes() {
    return concatBytes(this.#parts)
  }
}

export function encodePositionBuffer(positions: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(positions.length * 4)
  const view = new DataView(bytes.buffer)
  positions.forEach((value, index) => view.setFloat32(index * 4, value, true))
  return bytes
}

export function encodeFaceIndexBuffer(faces: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(faces.length * 4)
  const view = new DataView(bytes.buffer)
  faces.forEach((value, index) => view.setUint32(index * 4, value, true))
  return bytes
}

export interface ShellBufferIdentity {
  positionBytes: Uint8Array
  faceBytes: Uint8Array
  positionBufferSha256: string
  faceIndexBufferSha256: string
  viewerBindingSha256: string
}

export async function computeShellBufferIdentity(
  shellKey: ShellKey,
  shell: ShellGeometry,
): Promise<ShellBufferIdentity> {
  const positionBytes = encodePositionBuffer(shell.positions)
  const faceBytes = encodeFaceIndexBuffer(shell.faces)
  const bindingPreimage = new HashPreimage()
    .token('A26P_VIEWER_SHELL_BINDING_V1')
    .token(shellKey)
    .u64(shell.positions.length / 3)
    .u64(shell.faces.length / 3)
    .blob(positionBytes)
    .blob(faceBytes)
    .bytes()
  const [positionBufferSha256, faceIndexBufferSha256, viewerBindingSha256] = await Promise.all([
    sha256Hex(positionBytes),
    sha256Hex(faceBytes),
    sha256Hex(bindingPreimage),
  ])
  return {
    positionBytes,
    faceBytes,
    positionBufferSha256: `sha256:${positionBufferSha256}`,
    faceIndexBufferSha256: `sha256:${faceIndexBufferSha256}`,
    viewerBindingSha256: `sha256:${viewerBindingSha256}`,
  }
}

export interface CompiledFromShellIdentity {
  shell: ShellKey
  faceCount: number
  faceIndexBufferSha256: string
}

export async function computeCompiledFrom(
  compilerVersion: string,
  spec: JsonValue,
  fieldBytes: Uint8Array,
  shells: readonly CompiledFromShellIdentity[],
): Promise<{ compiledFrom: string; specBytes: Uint8Array }> {
  const specBytes = encoder.encode(canonicalizeJson(spec))
  const preimage = new HashPreimage()
    .token('A26P_COMPILED_FROM_V1')
    .token(compilerVersion)
    .blob(specBytes)
    .blob(fieldBytes)
    .u32(shells.length)
  shells.forEach((shell) => {
    preimage.token(shell.shell).u64(shell.faceCount).digest(shell.faceIndexBufferSha256)
  })
  return {
    compiledFrom: `sha256:${await sha256Hex(preimage.bytes())}`,
    specBytes,
  }
}

export async function computePartitionId(compiledFrom: string, regionsBytes: Uint8Array): Promise<string> {
  const preimage = new HashPreimage()
    .token('A26P_PARTITION_ID_V1')
    .digest(compiledFrom)
    .blob(regionsBytes)
    .bytes()
  return `sha256:${await sha256Hex(preimage)}`
}
