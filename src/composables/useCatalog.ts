import { shallowRef } from 'vue'
import type { CatalogEntry } from '@/domain/catalog'

const entries = shallowRef<CatalogEntry[]>([])
let loading: Promise<void> | undefined

// the device catalog, empty until load() has fetched it. It is several times the size of a panel, so it stays out of
// the start of the app
export function useCatalog() {
  function load() {
    loading ??= import('@/catalog').then(
      (m) => void (entries.value = m.CATALOG),
      // offline before it was ever cached: the next device tries again
      () => (loading = undefined),
    )
  }
  return { entries, load }
}
