// The schema drops what it does not know. A file written by a newer version of the app would then lose data as soon as
// an older one saves it, so unknown fields are carried over: this version ignores them and hands them on.
export function keepUnknown<T>(raw: unknown, parsed: T): T {
  merge(raw, parsed)
  return parsed
}

function merge(raw: unknown, parsed: unknown) {
  if (Array.isArray(raw) && Array.isArray(parsed)) {
    // the schema neither drops nor reorders entries
    parsed.forEach((x, i) => merge(raw[i], x))
  } else if (isObject(raw) && isObject(parsed)) {
    for (const [k, v] of Object.entries(raw)) {
      if (Object.hasOwn(parsed, k)) merge(v, parsed[k])
      // assigning this key would change the object's prototype instead
      else if (v !== undefined && k !== '__proto__') parsed[k] = v
    }
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
