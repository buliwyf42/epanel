// The id Git gives a file's content. GitHub reports it for the published file, so comparing it with the id of what the
// app loaded tells whether the repository has moved on since, whatever the file's size.
export async function gitBlobSha(content: string | Uint8Array): Promise<string> {
  const body = typeof content === 'string' ? new TextEncoder().encode(content) : content
  const head = new TextEncoder().encode(`blob ${body.length}\0`)
  const all = new Uint8Array(head.length + body.length)
  all.set(head)
  all.set(body, head.length)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', all))
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')
}
