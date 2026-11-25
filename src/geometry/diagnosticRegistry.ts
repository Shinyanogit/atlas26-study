export type DiagnosticKey =
  | 'omega_lvfw'
  | 'omega_ivs'
  | 'placement_outlier_lvfw'
  | 'placement_outlier_ivs'
  | 'coverage_gap_lvfw'
  | 'coverage_gap_ivs'

export type DiagnosticKind =
  | 'quantitative_reference'
  | 'candidate_outlier'
  | 'authority_gap'

export const diagnosticKeyOrder: DiagnosticKey[] = [
  'omega_lvfw',
  'omega_ivs',
  'placement_outlier_lvfw',
  'placement_outlier_ivs',
  'coverage_gap_lvfw',
  'coverage_gap_ivs',
]

export const diagnosticMetadata: Record<DiagnosticKey, {
  displayName: string
  shortName: string
  color: string
  kind: DiagnosticKind
  measuredWall: true
  defaultOpacity: number
  detail: string
}> = {
  omega_lvfw: {
    displayName: 'Omega reference — LVFW',
    shortName: 'Ω-LV',
    color: '#22D3EE',
    kind: 'quantitative_reference',
    measuredWall: true,
    defaultOpacity: 0.22,
    detail: 'source-only coverage authority',
  },
  omega_ivs: {
    displayName: 'Omega reference — IVS',
    shortName: 'Ω-IVS',
    color: '#67E8F9',
    kind: 'quantitative_reference',
    measuredWall: true,
    defaultOpacity: 0.22,
    detail: 'source-only coverage authority',
  },
  placement_outlier_lvfw: {
    displayName: 'Placement outlier — LVFW',
    shortName: 'P-LV',
    color: '#EF4444',
    kind: 'candidate_outlier',
    measuredWall: true,
    defaultOpacity: 0.96,
    detail: 'candidate faces outside the locked bulk tolerance',
  },
  placement_outlier_ivs: {
    displayName: 'Placement outlier — IVS',
    shortName: 'P-IVS',
    color: '#FB7185',
    kind: 'candidate_outlier',
    measuredWall: true,
    defaultOpacity: 0.96,
    detail: 'candidate faces outside the locked bulk tolerance',
  },
  coverage_gap_lvfw: {
    displayName: 'Coverage gap — LVFW',
    shortName: 'C-LV',
    color: '#F59E0B',
    kind: 'authority_gap',
    measuredWall: true,
    defaultOpacity: 0.96,
    detail: 'Omega faces not covered within the locked bulk tolerance',
  },
  coverage_gap_ivs: {
    displayName: 'Coverage gap — IVS',
    shortName: 'C-IVS',
    color: '#FACC15',
    kind: 'authority_gap',
    measuredWall: true,
    defaultOpacity: 0.96,
    detail: 'Omega faces not covered within the locked bulk tolerance',
  },
}
