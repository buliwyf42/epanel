import type { Terminal } from '@/domain/model'

// IEC 60445 conductor colours; PE gets yellow dashes on top
const COLORS: Record<string, string> = { L1: '#7a4a2a', L2: '#1c1917', L3: '#8a8a8a', N: '#2563eb', PE: '#16a34a' }
// a colour no conductor has: which one it is, is not entered
const NO_CONDUCTOR = '#c026d3'

export const leadColor = (c: Terminal['conductor']) => (c ? COLORS[c]! : NO_CONDUCTOR)
