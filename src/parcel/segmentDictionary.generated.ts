export const SEGMENT_DICTIONARY_VERSION = "axel.2026-07-15.s+l17.v1" as const
export const ACTIVE_SEGMENT_DISPLAY_PALETTE = "hueLightness" as const

export const SEGMENT_DICTIONARY = [
  { id: 111, name: "bLI", level: "base", wallGroup: "lv", shell: "lvfw", color: "#962D39", solverRGB: [0.72,0.05,0.08], displayOrder: 3, role: null, displayColors: {"hueLightness":"#FFD919","balancedGreen":"#FFD919","saturationLed":"#FFD919"} },
  { id: 112, name: "bLIL", level: "base", wallGroup: "lv", shell: "lvfw", color: "#972E2D", solverRGB: [0.86,0.11,0.07], displayOrder: 2, role: null, displayColors: {"hueLightness":"#FF9C19","balancedGreen":"#FF9C19","saturationLed":"#FF9C19"} },
  { id: 113, name: "bLAL", level: "base", wallGroup: "lv", shell: "lvfw", color: "#96301F", solverRGB: [0.95,0.23,0.08], displayOrder: 1, role: null, displayColors: {"hueLightness":"#FF5E19","balancedGreen":"#FF5E19","saturationLed":"#FF5E19"} },
  { id: 114, name: "bLA", level: "base", wallGroup: "lv", shell: "lvfw", color: "#95330B", solverRGB: [0.78,0.3,0.1], displayOrder: 0, role: null, displayColors: {"hueLightness":"#F13321","balancedGreen":"#F13321","saturationLed":"#F13321"} },
  { id: 121, name: "mLI", level: "mid", wallGroup: "lv", shell: "lvfw", color: "#CA545D", solverRGB: [0.82,0.12,0.2], displayOrder: 3, role: null, displayColors: {"hueLightness":"#D1B215","balancedGreen":"#D1B215","saturationLed":"#D1B215"} },
  { id: 122, name: "mLIL", level: "mid", wallGroup: "lv", shell: "lvfw", color: "#CA5551", solverRGB: [0.94,0.2,0.14], displayOrder: 2, role: null, displayColors: {"hueLightness":"#D18015","balancedGreen":"#D18015","saturationLed":"#D18015"} },
  { id: 123, name: "mLAL", level: "mid", wallGroup: "lv", shell: "lvfw", color: "#CA5843", solverRGB: [1,0.36,0.1], displayOrder: 1, role: null, displayColors: {"hueLightness":"#D14D15","balancedGreen":"#D14D15","saturationLed":"#D14D15"} },
  { id: 124, name: "mLA", level: "mid", wallGroup: "lv", shell: "lvfw", color: "#C85A35", solverRGB: [0.88,0.43,0.14], displayOrder: 0, role: null, displayColors: {"hueLightness":"#BC3522","balancedGreen":"#BC3522","saturationLed":"#BC3522"} },
  { id: 131, name: "aLI", level: "apical", wallGroup: "lv", shell: "lvfw", color: "#F1878C", solverRGB: [0.9,0.22,0.34], displayOrder: 2, role: null, displayColors: {"hueLightness":"#A88F11","balancedGreen":"#A88F11","saturationLed":"#A88F11"} },
  { id: 132, name: "aLL", level: "apical", wallGroup: "lv", shell: "lvfw", color: "#F2897B", solverRGB: [1,0.32,0.22], displayOrder: 1, role: null, displayColors: {"hueLightness":"#A05123","balancedGreen":"#A05123","saturationLed":"#A05123"} },
  { id: 133, name: "aLA", level: "apical", wallGroup: "lv", shell: "lvfw", color: "#F08D6A", solverRGB: [1,0.49,0.16], displayOrder: 0, role: null, displayColors: {"hueLightness":"#A81111","balancedGreen":"#A81111","saturationLed":"#A81111"} },
  { id: 141, name: "aLT", level: "apical", wallGroup: "lv", shell: "lvfw", color: "#FBB7AD", solverRGB: [0.98,0.68,0.22], displayOrder: 0, role: "trueApex", displayColors: {"hueLightness":"#6B0300","balancedGreen":"#6B0300","saturationLed":"#6B0300"} },
  { id: 311, name: "bSA", level: "base", wallGroup: "septum", shell: "ivs", color: "#2E6720", solverRGB: [0.5,0.82,0.12], displayOrder: 0, role: null, displayColors: {"hueLightness":"#72ECA9","balancedGreen":"#80E0BB","saturationLed":"#62F091"} },
  { id: 312, name: "bSI", level: "base", wallGroup: "septum", shell: "ivs", color: "#1B683E", solverRGB: [0.2,0.62,0.1], displayOrder: 1, role: null, displayColors: {"hueLightness":"#9EC445","balancedGreen":"#87C05C","saturationLed":"#9DC1A4"} },
  { id: 321, name: "mSA", level: "mid", wallGroup: "septum", shell: "ivs", color: "#539344", solverRGB: [0.12,0.76,0.29], displayOrder: 0, role: null, displayColors: {"hueLightness":"#0D9B5F","balancedGreen":"#409577","saturationLed":"#029C4E"} },
  { id: 322, name: "mSI", level: "mid", wallGroup: "septum", shell: "ivs", color: "#179765", solverRGB: [0.05,0.48,0.25], displayOrder: 1, role: null, displayColors: {"hueLightness":"#4E7300","balancedGreen":"#4B782B","saturationLed":"#58735D"} },
  { id: 331, name: "aS", level: "apical", wallGroup: "septum", shell: "ivs", color: "#6FC082", solverRGB: [0.08,0.68,0.52], displayOrder: 0, role: null, displayColors: {"hueLightness":"#143520","balancedGreen":"#083E18","saturationLed":"#00441B"} },
] as const

export const RV_SEGMENT_DICTIONARY_VERSION = "axel.2026-07-24.rv9.provisional.v1" as const
export const ACTIVE_RV_SEGMENT_DISPLAY_PALETTE = "purpleDepth" as const

export const RV_SEGMENT_DICTIONARY = [
  { id: 211, name: "bRI", level: "base", wallGroup: "rv", shell: "rvfw", color: "#8976DF", solverRGB: [0.5373,0.4627,0.8745], displayOrder: 3, role: null, displayColors: {"purpleDepth":"#8976DF"} },
  { id: 212, name: "bRIL", level: "base", wallGroup: "rv", shell: "rvfw", color: "#AD86EB", solverRGB: [0.6784,0.5255,0.9216], displayOrder: 2, role: null, displayColors: {"purpleDepth":"#AD86EB"} },
  { id: 213, name: "bRAL", level: "base", wallGroup: "rv", shell: "rvfw", color: "#D681EA", solverRGB: [0.8392,0.5059,0.9176], displayOrder: 1, role: null, displayColors: {"purpleDepth":"#D28FD5"} },
  { id: 214, name: "bRA", level: "base", wallGroup: "rv", shell: "rvfw", color: "#F4A3E8", solverRGB: [0.9569,0.6392,0.9098], displayOrder: 0, role: "outflowEntry", displayColors: {"purpleDepth":"#F4A3E8"} },
  { id: 221, name: "mRI", level: "mid", wallGroup: "rv", shell: "rvfw", color: "#7C3AED", solverRGB: [0.4863,0.2275,0.9294], displayOrder: 2, role: null, displayColors: {"purpleDepth":"#7C3AED"} },
  { id: 222, name: "mRIL", level: "mid", wallGroup: "rv", shell: "rvfw", color: "#A855F7", solverRGB: [0.6588,0.3333,0.9686], displayOrder: 1, role: null, displayColors: {"purpleDepth":"#A855F7"} },
  { id: 223, name: "mRAL", level: "mid", wallGroup: "rv", shell: "rvfw", color: "#C026D3", solverRGB: [0.7529,0.149,0.8275], displayOrder: 0, role: null, displayColors: {"purpleDepth":"#CA3DC1"} },
  { id: 231, name: "aRI", level: "apical", wallGroup: "rv", shell: "rvfw", color: "#5B21B6", solverRGB: [0.3569,0.1294,0.7137], displayOrder: 1, role: null, displayColors: {"purpleDepth":"#5B21B6"} },
  { id: 232, name: "aRL", level: "apical", wallGroup: "rv", shell: "rvfw", color: "#7E22CE", solverRGB: [0.4941,0.1333,0.8078], displayOrder: 0, role: null, displayColors: {"purpleDepth":"#610BEC"} },
] as const
