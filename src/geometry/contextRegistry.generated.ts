export type ContextKey = "la" | "ra" | "aorta" | "pa" | "ivc"

export const contextKeyOrder: ContextKey[] = [
  "la",
  "ra",
  "aorta",
  "pa",
  "ivc",
]

export const contextMetadata: Record<ContextKey, {
  displayName: string
  shortName: string
  color: string
  kind: "cavity" | "lumen"
}> = {
  la: { displayName: "Left atrium", shortName: "LA", color: "#3B82F6", kind: "cavity" },
  ra: { displayName: "Right atrium", shortName: "RA", color: "#06B6D4", kind: "cavity" },
  aorta: { displayName: "Aorta", shortName: "AO", color: "#F59E0B", kind: "lumen" },
  pa: { displayName: "Pulmonary artery", shortName: "PA", color: "#C4B5FD", kind: "lumen" },
  ivc: { displayName: "Inferior vena cava", shortName: "IVC", color: "#2DD4BF", kind: "lumen" },
}
