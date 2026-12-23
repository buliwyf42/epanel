import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeBundle, toJson } from '@/domain/bundle'
import { encryptJson } from '@/domain/crypto'
import { gitBlobSha } from '@/lib/gitSha'
import { useData } from '../data'
import { useSite } from '../site'

const idb = vi.hoisted(() => new Map<string, unknown>())
vi.mock('idb-keyval', () => ({
  get: async (k: string) => idb.get(k),
  set: async (k: string, v: unknown) => void idb.set(k, structuredClone(v)),
  del: async (k: string) => void idb.delete(k),
}))

const PW = 'same password'
const bundle = (title: string, id?: string) => makeBundle({ meta: { title, id }, supply: {} })
const files: Record<string, string> = {}
const local = new Map<string, string>()

// opens the panel at this path as a fresh page would
async function open(path: string, key: string | undefined = PW) {
  vi.stubGlobal('document', { baseURI: `https://power.lan${path}` })
  setActivePinia(createPinia())
  const data = useData()
  await data.init({ key: key || undefined })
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
  local.clear()
  for (const id of ['vs00', 'vs30']) files[`https://power.lan/${id}/app/panel.enc.json`] = JSON.stringify(await encryptJson(bundle(id, id), PW, 1000))
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => local.get(k) ?? null,
    setItem: (k: string, v: string) => void local.set(k, v),
    removeItem: (k: string) => void local.delete(k),
  })
  vi.stubGlobal('fetch', async (url: string | URL) => new Response(files[String(url)]))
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

it('remembers a password per panel and leaves those of other panels alone', async () => {
  local.set('panel.key', 'password of another panel')
  expect((await open('/vs00/app/', '')).status).toBe('locked')
  expect(local.get('panel.key')).toBe('password of another panel')
  await open('/vs00/app/')
  expect(local.get('panel.key:/vs00/app/')).toBe(PW)
  expect((await open('/vs00/app/', '')).status).toBe('ready')
})

it('takes the password of an older version, and locking removes it as well', async () => {
  local.set('panel.key', PW)
  const data = await open('/vs30/app/', '')
  expect(data.status).toBe('ready')
  data.lock()
  expect(local.size).toBe(0)
  expect((await open('/vs30/app/', '')).status).toBe('locked')
})

it('links to panels on this host with the password, to others without, and to nothing but web pages', async () => {
  const b = bundle('vs00', 'vs00')
  b.data.meta.site = '/site.json'
  files['https://power.lan/vs00/app/panel.enc.json'] = JSON.stringify(await encryptJson(b, PW, 1000))
  files['https://power.lan/site.json'] = JSON.stringify(
    ['/a/app/', 'https://power.lan/b/app/', 'https://evil.example/app/', '//evil.example/app/', 'http://power.lan/app/', 'javascript:alert(1)//'].map((app, i) => ({ id: `p${i}`, title: 't', app, from: 'vs00.Q1' })),
  )
  await open('/vs00/app/')
  const site = useSite()
  await vi.waitFor(() => expect(site.boards).toHaveLength(6))
  expect(site.fedBy('Q1').map((x) => x.href?.includes('k='))).toEqual([true, true, false, false, false, undefined])
})

it('blames a file from a newer version on the version, and keeps the remembered password', async () => {
  files['https://power.lan/vs00/app/panel.enc.json'] = JSON.stringify(await encryptJson({ ...bundle('vs00', 'vs00'), version: 2 }, PW, 1000))
  expect((await open('/vs00/app/')).error).toBe('newer')
  local.set('panel.key:/vs00/app/', PW)
  expect((await open('/vs00/app/', '')).error).toBe('newer')
  expect(local.get('panel.key:/vs00/app/')).toBe(PW)
  expect((await open('/vs00/app/', 'not the password')).error).toBe('wrong-password')
})
