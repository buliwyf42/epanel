import { describe, expect, it } from 'vitest'
import { boardsFedBy, isSiteIndex, parseFrom, type SiteBoard } from '../site'

// the house this was built for: VS31 hangs off VS30, which hangs off VS00
const house: SiteBoard[] = [
  { id: 'VS00', title: 'Hauptverteilung', app: '/vs00/app/' },
  { id: 'VS10', title: 'Kellereingang', app: '/vs10/app/', from: 'VS00.FU3' },
  { id: 'VS30', title: 'Heizung', app: '/vs30/app/', from: 'VS00.QF20' },
  { id: 'VS31', title: 'Workshop', app: '/vs31/app/', from: 'VS30.XB-L1' },
]

describe('site', () => {
  it('reads a feeder reference', () => {
    expect(parseFrom('VS00.QF20')).toEqual({ board: 'VS00', device: 'QF20' })
    expect(parseFrom('VS30.XB-L1')).toEqual({ board: 'VS30', device: 'XB-L1' })
    expect(parseFrom('QF20')).toBeUndefined()
    expect(parseFrom(undefined)).toBeUndefined()
  })

  it('finds every panel that goes dark with a device, children of dark panels included', () => {
    expect(boardsFedBy(house, 'VS00', 'QF20').map((b) => b.id)).toEqual(['VS30', 'VS31'])
    expect(boardsFedBy(house, 'VS00', 'FU3').map((b) => b.id)).toEqual(['VS10'])
    expect(boardsFedBy(house, 'VS30', 'XB-L1').map((b) => b.id)).toEqual(['VS31'])
    expect(boardsFedBy(house, 'VS00', 'F1')).toEqual([])
  })

  it('stops on a looped index', () => {
    const loop: SiteBoard[] = [
      { id: 'A', title: 'A', app: '/a/', from: 'B.X' },
      { id: 'B', title: 'B', app: '/b/', from: 'A.Y' },
    ]
    expect(boardsFedBy(loop, 'A', 'Y').map((b) => b.id)).toEqual(['B'])
  })

  it('accepts only a list of panels', () => {
    expect(isSiteIndex(house)).toBe(true)
    expect(isSiteIndex({ boards: house })).toBe(false)
    expect(isSiteIndex([{ id: 'X' }])).toBe(false)
  })
})
