import { isEnvelope, type EncryptedEnvelope } from './crypto'
import type { Bundle, ValidationIssue } from './model'
import { PanelData, type PanelInput, safeParsePanel } from './schema'
import { keepUnknown } from './unknown'

export function makeBundle(data: PanelInput, assets: Record<string, string> = {}): Bundle {
  return { format: 'panel-bundle', version: 1, data: PanelData.parse(data), assets }
}

export function validateData(data: unknown): ValidationIssue[] {
  const r = safeParsePanel(data)
  return r.ok ? [] : r.issues
}

export type ParsedInput =
  | { kind: 'bundle'; bundle: Bundle }
  | { kind: 'encrypted'; envelope: EncryptedEnvelope }
  // newer: written in a format this version of the app does not know yet
  | { kind: 'invalid'; issues: ValidationIssue[]; newer?: true }

// raised only when older versions of the app must not open the file any more; a new optional field needs no new version
const FORMAT_VERSION = 1

export function bundleFromUnknown(raw: unknown): ParsedInput {
  if (isEnvelope(raw)) return { kind: 'encrypted', envelope: raw }
  const obj = raw as { format?: string; version?: unknown; data?: unknown; assets?: Record<string, string> }
  if ((obj?.format === 'panel-bundle' || obj?.format === 'panel-enc') && typeof obj.version === 'number' && obj.version > FORMAT_VERSION)
    return { kind: 'invalid', newer: true, issues: [{ path: 'version', message: String(obj.version) }] }
  const isBundle = obj && typeof obj === 'object' && obj.format === 'panel-bundle'
  const source = isBundle ? obj.data : raw
  const r = safeParsePanel(source)
  if (!r.ok) return { kind: 'invalid', issues: r.issues }
  return { kind: 'bundle', bundle: { format: 'panel-bundle', version: 1, data: keepUnknown(source, r.data), assets: isBundle ? (obj.assets ?? {}) : {} } }
}

// js-yaml is only needed for hand-written files, so it stays out of the startup bundle
const loadYaml = () => import('js-yaml')

export async function parseText(text: string): Promise<ParsedInput> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    try {
      raw = (await loadYaml()).load(text)
    } catch (e) {
      return { kind: 'invalid', issues: [{ path: '', message: (e as Error).message }] }
    }
  }
  return bundleFromUnknown(raw)
}

export async function toYaml(b: Bundle): Promise<string> {
  return (await loadYaml()).dump(b, { lineWidth: -1, noRefs: true })
}

export function toJson(b: Bundle): string {
  return JSON.stringify(b, null, 2)
}
