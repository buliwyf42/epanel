import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeBundle, toJson } from '@/domain/bundle'
import { encryptJson } from '@/domain/crypto'
import { gitBlobSha } from '@/lib/gitSha'
import { useData } from '../data'

const idb = vi.hoisted(() => new Map<string, unknown>())
vi.mock('idb-keyval', () => ({
  get: async (k: string) => idb.get(k),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
}))

const PW = 'same password'
const bundle = (title: string, id?: string) => makeBundle({ meta: { title, id }, supply: {} })
const files: Record<string, string> = {}

// opens the panel at this path as a fresh page would
async function open(path: string) {
  vi.stubGlobal('document', { baseURI: `https://power.lan${path}` })
  setActivePinia(createPinia())
  const data = useData()
  await data.init({ key: PW })
  return data
}

async function edit(data: ReturnType<typeof useData>, address: string) {
  data.startDraft()
  await nextTick()
  data.draft!.data.meta.address = address
  await vi.waitFor(() => expect(data.draftSavedAt).toBeTruthy(), { timeout: 4000 })
}

beforeEach(async () => {
  idb.clear()
  for (const id of ['vs00', 'vs30']) files[`https://power.lan/${id}/app/panel.enc.json`] = JSON.stringify(await encryptJson(bundle(id, id), PW, 1000))
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} })
  vi.stubGlobal('fetch', async (url: string) => new Response(files[url]))
})
afterEach(() => vi.unstubAllGlobals())

it('keeps the drafts of two panels on one host apart', async () => {
  await edit(await open('/vs00/app/'), 'edited')
  const other = await open('/vs30/app/')
  expect(other.hasDraft).toBe(false)
  expect(other.data?.meta.title).toBe('vs30')
  const same = await open('/vs00/app/index.html')
  expect(same.data?.meta.address).toBe('edited')
})

it('hands a draft of an older version only to the panel it belongs to', async () => {
  const old = bundle('vs00', 'vs00')
  old.data.meta.address = 'old draft'
  idb.set('panel.draft', await encryptJson(old, PW, 1000))
  expect((await open('/vs30/app/')).hasDraft).toBe(false)
  expect(idb.has('panel.draft')).toBe(true)
  const data = await open('/vs00/app/')
  expect(data.data?.meta.address).toBe('old draft')
  // nothing says what it started from, so publishing has to ask
  expect(data.publishBase()).toBeUndefined()
  expect([...idb.keys()]).toEqual(['panel.draft:/vs00/app/'])
})

it('remembers across a reload which published file the draft started from', async () => {
  const url = 'https://power.lan/vs00/app/panel.enc.json'
  const before = await gitBlobSha(files[url]!)
  const first = await open('/vs00/app/')
  await edit(first, 'edited')
  expect(first.publishBase()).toBe(before)
  files[url] = JSON.stringify(await encryptJson(bundle('vs00', 'vs00'), PW, 1000))
  const again = await open('/vs00/app/')
  expect(again.publishBase()).toBe(before)
  await again.discardDraft()
  expect(again.publishBase()).toBe(await gitBlobSha(files[url]!))
})

it('keeps a file imported while an upload is running', async () => {
  const data = await open('/vs00/app/')
  data.startDraft()
  const written = data.revision
  await data.importIntoDraft(toJson(bundle('imported')))
  await data.commitDraft(written)
  expect(data.draft?.data.meta.title).toBe('imported')
})
