function rejectDuplicateObjectKeys(source: string) {
  let index = 0

  const skipWhitespace = () => {
    while (/\s/.test(source[index] ?? '')) index += 1
  }

  const readString = () => {
    const start = index
    index += 1
    while (index < source.length) {
      if (source[index] === '\\') {
        index += 2
      } else if (source[index] === '"') {
        index += 1
        return JSON.parse(source.slice(start, index)) as string
      } else {
        index += 1
      }
    }
    throw new Error('Invalid JSON string.')
  }

  const readValue = () => {
    skipWhitespace()
    if (source[index] === '{') {
      index += 1
      skipWhitespace()
      const keys = new Set<string>()
      if (source[index] === '}') {
        index += 1
        return
      }
      while (index < source.length) {
        skipWhitespace()
        const key = readString()
        if (keys.has(key)) throw new Error(`JSON contains duplicate object key ${JSON.stringify(key)}.`)
        keys.add(key)
        skipWhitespace()
        index += 1
        readValue()
        skipWhitespace()
        if (source[index] === '}') {
          index += 1
          return
        }
        index += 1
      }
    } else if (source[index] === '[') {
      index += 1
      skipWhitespace()
      if (source[index] === ']') {
        index += 1
        return
      }
      while (index < source.length) {
        readValue()
        skipWhitespace()
        if (source[index] === ']') {
          index += 1
          return
        }
        index += 1
      }
    } else if (source[index] === '"') {
      readString()
    } else {
      while (index < source.length && !/[\s,\]}]/.test(source[index])) index += 1
    }
  }

  readValue()
}

export function parseJsonStrict(source: string): unknown {
  const parsed: unknown = JSON.parse(source)
  rejectDuplicateObjectKeys(source)
  return parsed
}

