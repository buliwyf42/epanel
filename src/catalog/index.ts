// All catalog files in one chunk. Loaded on demand through useCatalog: the panel itself works without it.
import type { CatalogEntry } from '@/domain/catalog'

const files = import.meta.glob<CatalogEntry[]>('./*.json', { eager: true, import: 'default' })
export const CATALOG: CatalogEntry[] = Object.values(files).flat()
