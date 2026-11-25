import type { RegionDictionaryEntry } from '../types'
import { RV_SEGMENT_DICTIONARY, SEGMENT_DICTIONARY } from './segmentDictionary.generated'

export { RV_SEGMENT_DICTIONARY, SEGMENT_DICTIONARY } from './segmentDictionary.generated'

function packageDictionary(
  sourceDictionary: readonly (typeof SEGMENT_DICTIONARY[number] | typeof RV_SEGMENT_DICTIONARY[number])[],
): RegionDictionaryEntry[] {
  return sourceDictionary.map((source) => {
    const entry: RegionDictionaryEntry = {
      id: source.id,
      name: source.name,
      level: source.level,
      wallGroup: source.wallGroup,
      shell: source.shell,
      color: source.color,
      excluded: false,
    }
    if (source.role) entry.role = source.role
    return entry
  })
}

export const PACKAGE_SEGMENT_DICTIONARY = packageDictionary(SEGMENT_DICTIONARY)
export const PACKAGE_RV_SEGMENT_DICTIONARY = packageDictionary(RV_SEGMENT_DICTIONARY)
export const PACKAGE_SEGMENT_DICTIONARY_26 = [
  ...PACKAGE_SEGMENT_DICTIONARY,
  ...PACKAGE_RV_SEGMENT_DICTIONARY,
].toSorted((left, right) => left.id - right.id)
