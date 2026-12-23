export function decode(data: string) {
  const bytes = atob(data)
  const result = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) result[i] = bytes.charCodeAt(i)
  return result
}

export function scriptUrl(script: Uint8Array<ArrayBuffer>) {
  return URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
}

export async function unpack(data: string) {
  const stream = new Blob([decode(data)]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
