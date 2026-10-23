import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { appUrl } from '@/lib/appUrl'
import { isDesktop } from '@/platform'
import { boardsFedBy, isSiteIndex, parseFrom, type SiteBoard } from '@/domain/site'
import { useData } from './data'

// The other panels of the house, from the site index named in meta.site. Only the web app fetches it: the desktop
// editor has no address to resolve a relative index against, and shows the feeder reference as plain text instead.
export const useSite = defineStore('site', () => {
  const data = useData()
  const boards = ref<SiteBoard[]>([])

  watch(
    () => data.data?.meta.site,
    async (url) => {
      boards.value = []
      if (!url || isDesktop) return
      try {
        const res = await fetch(new URL(url, document.baseURI), { cache: 'no-cache' })
        const json: unknown = res.ok ? await res.json() : null
        if (isSiteIndex(json)) boards.value = json
      } catch {
        // offline or no index: the panel works on its own, the links between panels are just missing
      }
    },
    { immediate: true },
  )

  // links carry the key like a QR code does, so moving between panels asks for no password
  const link = (b: SiteBoard, path: string) => appUrl(b.app, path, data.password)

  const fedFrom = computed(() => {
    const f = parseFrom(data.data?.supply.from)
    if (!f) return undefined
    const b = boards.value.find((x) => x.id === f.board)
    return { ...f, title: b?.title, href: b ? link(b, `/d/${f.device}`) : undefined }
  })

  function fedBy(device: string) {
    const self = data.data?.meta.id
    if (!self) return []
    return boardsFedBy(boards.value, self, device).map((b) => ({ ...b, href: link(b, '/') }))
  }

  return { boards, fedFrom, fedBy }
})
