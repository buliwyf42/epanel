import { afterEach, describe, expect, it, vi } from 'vitest'
import { gitBlobSha } from '../gitSha'
import { emptyTarget, loadTarget, PublishConflict, publishFile, saveTarget } from '../github'

const target = { ...emptyTarget(), owner: 'o', repo: 'r', token: 't' }

// a repository holding one file, or none
function github(sha?: string) {
  const puts: { sha?: string }[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    if (init.method !== 'PUT') return sha ? Response.json({ sha }) : new Response('', { status: 404 })
    puts.push(JSON.parse(init.body as string))
    return Response.json({ commit: { html_url: 'u' }, content: { sha: 'new' } })
  })
  return puts
}

afterEach(() => vi.unstubAllGlobals())

describe('publishFile', () => {
  it('replaces the file the draft started from', async () => {
    const puts = github('a')
    expect(await publishFile(target, 'x', 'm', 'a')).toEqual({ commitUrl: 'u', sha: 'new' })
    expect(puts[0]!.sha).toBe('a')
  })

  it('writes nothing over another version, known or not', async () => {
    const puts = github('b')
    for (const base of ['a', undefined]) {
      const e = await publishFile(target, 'x', 'm', base).catch((e: unknown) => e)
      expect(e).toBeInstanceOf(PublishConflict)
      expect((e as PublishConflict).sha).toBe('b')
    }
    expect(puts).toEqual([])
  })

  it('creates a file that is not there yet', async () => {
    const puts = github()
    await publishFile(target, 'x', 'm', undefined)
    expect(puts).toHaveLength(1)
  })
})

it('names content as Git does', async () => {
  // git hash-object
  expect(await gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
})

it('keeps a publish target per panel and falls back to the shared one of older versions', async () => {
  const store = new Map<string, string>([['panel.github', JSON.stringify({ owner: 'old', repo: 'shared' })]])
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
  const at = (path: string) => vi.stubGlobal('document', { baseURI: `https://power.lan${path}` })
  at('/vs00/app/')
  await saveTarget({ ...target, repo: 'vs00' }, false, null)
  expect((await loadTarget(null)).repo).toBe('vs00')
  at('/vs30/app/')
  expect((await loadTarget(null)).repo).toBe('shared')
})
