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

  // Keep field selection and presentation here. Blood computes both margins.
  function pivot(records,{row,column,value,mode='sum'}={}){
    const keys=[row,column,value]
    if(!Array.isArray(records)||!records.length||records.length>100000||
       !keys.every(k=>typeof k==='string'&&k.trim())||new Set(keys).size!==3||
       !['sum','count'].includes(mode))throw TypeError('Invalid pivot options')
    const n=records.length, rows=new Map(), cols=new Map()
    const codes=new Uint32Array(2*n),values=new Int32Array(n),valid=new Uint8Array(n)
    function code(map,label,limit){
      if(typeof label!=='string'||!label||label.length>128||label.trim()!==label||
         !label.isWellFormed()||/[\x00-\x1f]/.test(label)||label.toLowerCase()==='total')
        throw TypeError('Invalid or reserved pivot label')
      if(!map.has(label)){
        if(map.size===limit)throw RangeError('Too many distinct pivot labels')
        map.set(label,map.size)
      }
      return map.get(label)
    }
    for(const [i,item] of records.entries()){
      if(!item||!keys.every(k=>Object.hasOwn(item,k)))throw TypeError('Missing pivot field at row '+(i+1))
      codes[2*i]=code(rows,item[row],500)
      codes[2*i+1]=code(cols,item[column],14)
      const amount=item[value]
      if(amount===null)continue
      if(!Number.isInteger(amount)||amount< -2147483648||amount>2147483647)
        throw RangeError('Expected a signed int32 or null at row '+(i+1))
      values[i]=amount
      valid[i]=1
    }
    const header=['Group',...cols.keys(),'Total']
    if(new Set(header.map(k=>k.toLowerCase())).size!==header.length||
       header.some(k=>/^(0|[1-9]\d*)$/.test(k)))throw RangeError('Use distinct nonnumeric column labels')
    const cells=2*(rows.size+1)*(cols.size+1)
    const offset=Math.ceil(13*n/8)*8,size=offset+8*cells
    const p=e.blood_alloc(size,16)
    if(!p)throw RangeError('Cannot allocate pivot')
    try{
      new Uint32Array(e.memory.buffer,p,2*n).set(codes)
      new Int32Array(e.memory.buffer,p+8*n,n).set(values)
      new Uint8Array(e.memory.buffer,p+12*n,n).set(valid)
      if(e.ps_pivot(p,2*n,p+8*n,n,p+12*n,n,rows.size,cols.size,p+offset,cells)!==1)
        throw Error('Pivot failed')
      const result=new BigInt64Array(e.memory.buffer,p+offset,cells)
      return [...rows.keys(),'Total'].map((label,y)=>Object.fromEntries(header.map((key,x)=>{
        if(x===0)return [key,label]
        const i=2*(y*(cols.size+1)+x-1)
        const count=Number(result[i+1])
        return [key,mode==='count'?count:count?Number(result[i]):null]
      })))
    }finally{e.blood_free(p,size)}
  }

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
  return {pivot,write}
}
