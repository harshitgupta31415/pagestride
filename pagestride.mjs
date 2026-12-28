// Typed-array adapter for the same Blood exports used by native callers.
export async function createPagestride(source = new URL('./pagestride.wasm', import.meta.url)) {
  if (source instanceof URL || typeof source === 'string') {
    const response = await fetch(source)
    if (!response.ok) throw Error('Failed to load Pagestride: ' + response.status)
    source = await response.arrayBuffer()
  }
  const wasm = await WebAssembly.instantiate(source)
  const e = (wasm.instance ?? wasm).exports
  e.__wasm_call_ctors?.()

  function write(text,bookmarks=false,paper='A4') {
    if(!['A4','Letter'].includes(paper)||typeof bookmarks!=='boolean')throw TypeError('Expected A4 or Letter')
    const mode=Number(bookmarks)+(paper==='Letter'?2:0)
    const encode=(src,n,dst,len)=>e.ps_layout(src,n,mode,dst,len)
    if (typeof text !== 'string') throw TypeError('Expected a string')
    if (text.length === 0 || text.length > 1048576 || !text.isWellFormed()) throw RangeError('Expected 1–1,048,576 valid UTF-8 bytes')
    const bytes = new TextEncoder().encode(text)
    if (bytes.length > 1048576) throw RangeError('Input exceeds 1 MiB')
    const ptr = e.blood_alloc(bytes.length,16)
    if (!ptr) throw RangeError('Insufficient memory')
    try {
      new Uint8Array(e.memory.buffer,ptr,bytes.length).set(bytes)
      const length = encode(ptr,bytes.length,ptr,0)
      if (length <= 0) throw RangeError('Use printable ASCII and line breaks. Tabs and non-ASCII text are unsupported.')
      const output = e.blood_alloc(length,16)
      if (!output) throw RangeError('Insufficient output memory')
      try {
        if (encode(ptr,bytes.length,output,length) !== length) throw Error('Could not encode file')
        return new Uint8Array(e.memory.buffer,output,length).slice()
      } finally { e.blood_free(output,length) }
    } finally { e.blood_free(ptr,bytes.length) }
  }
  return {write}
}
