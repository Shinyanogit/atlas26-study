export const SYNTHETIC_PARCEL_SPIKE_PARAMETER = 'parcelSpike'

export function isSyntheticParcelSpikeEnabled(
  search = typeof window === 'undefined' ? '' : window.location.search,
  development = import.meta.env.DEV,
): boolean {
  return development && new URLSearchParams(search).get(SYNTHETIC_PARCEL_SPIKE_PARAMETER) === '1'
}
