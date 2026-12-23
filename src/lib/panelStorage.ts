// Several panels can live on one host (/vs00/app/, /vs30/app/). Browser storage belongs to the whole host, so whatever
// belongs to one panel gets the app's path in its key.
export function panelKey(name: string): string {
  return `${name}:${new URL('.', document.baseURI).pathname}`
}
