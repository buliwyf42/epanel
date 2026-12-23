// What a cable carries, by cross-section and by how it is laid: copper, PVC insulation, 30 °C, one circuit on its own.
// Reference methods of DIN VDE 0298-4 / IEC 60364-5-52. Where the two differ the lower value stands here. Bundled or
// warmer cables carry less, which this does not know.
// ponytail: 1.5 and 2.5 mm² were compared with published tables, the larger sizes still need a look at the standard

export const INSTALLATION_METHODS = ['A1', 'A2', 'B1', 'B2', 'C'] as const
export type InstallationMethod = (typeof INSTALLATION_METHODS)[number]

// fixed wiring for power and lighting starts here
export const MIN_SECTION = 1.5

// amperes with two loaded conductors (single phase) and with three
type Pair = [two: number, three: number]
const TABLE: [section: number, Record<InstallationMethod, Pair>][] = [
  [1.5, { A1: [14.5, 13.5], A2: [14, 13], B1: [17.5, 15.5], B2: [16.5, 15], C: [19.5, 17.5] }],
  [2.5, { A1: [19.5, 18], A2: [18.5, 17.5], B1: [24, 21], B2: [23, 20], C: [27, 24] }],
  [4, { A1: [26, 24], A2: [25, 23], B1: [32, 28], B2: [30, 27], C: [36, 32] }],
  [6, { A1: [34, 31], A2: [32, 29], B1: [41, 36], B2: [38, 34], C: [46, 41] }],
  [10, { A1: [46, 42], A2: [43, 39], B1: [57, 50], B2: [52, 46], C: [63, 57] }],
  [16, { A1: [61, 56], A2: [57, 52], B1: [76, 68], B2: [69, 62], C: [85, 76] }],
  [25, { A1: [80, 73], A2: [75, 68], B1: [101, 89], B2: [90, 80], C: [112, 96] }],
  [35, { A1: [99, 89], A2: [92, 83], B1: [125, 110], B2: [111, 99], C: [138, 119] }],
]

// the range over all methods, or a single value once the method is known. Undefined below MIN_SECTION; a size between
// two rows counts as the smaller one
export function ampacity(section: number, loaded: 2 | 3, method?: InstallationMethod): { min: number; max: number } | undefined {
  const row = TABLE.findLast(([s]) => section >= s)?.[1]
  if (!row) return undefined
  const values = (method ? [method] : INSTALLATION_METHODS).map((m) => row[m][loaded === 3 ? 1 : 0])
  return { min: Math.min(...values), max: Math.max(...values) }
}
