export function processData(api,input){
  const paper=input?.paper??'A4',capacity=paper==='Letter'?40:43
  function format(input){
    const rows=Array.isArray(input)?input:input?.groups
    const record=r=>r!==null&&typeof r==='object'&&!Array.isArray(r)
    if(!Array.isArray(rows)||!rows.length||!record(rows[0])||rows.length>10000)
      throw TypeError('Expected 1 to 10000 records or a grouped report')
    const keys=Object.keys(rows[0])
    if(keys.length<1||keys.length>16)throw RangeError('Expected 1 to 16 columns')
    function cell(x,row){
      if(x===null)return ''
      if(!['string','number','boolean'].includes(typeof x)||!String(x).isWellFormed()||
        (typeof x==='number'&&(!Number.isFinite(x)||(Number.isInteger(x)&&!Number.isSafeInteger(x))))||
        /[\u0000-\u001f]/.test(String(x)))throw TypeError('Invalid cell in row '+row)
      return String(x)
    }
    if(keys.some(k=>!k.trim()||k!==k.trimEnd()||k!==k.trimStart()))throw Error('Use nonempty trimmed column names')
    const header=keys.map(k=>cell(k,0))
    const data=rows.map((row,i)=>{
      if(!record(row)||Object.keys(row).length!==keys.length||!keys.every(k=>Object.hasOwn(row,k)))
        throw Error('Columns differ in row '+(i+1))
      return keys.map(k=>cell(row[k],i+1))
    })
    const title=Array.isArray(input)?'Record report':input.title??'Group report'
    if(typeof title!=='string'||!title.trim()||cell(title,0).length>58)throw Error('Choose a title of 1 to 58 characters')

    const layout=Array.isArray(input)||input.layout===undefined?{}:input.layout
    if(!record(layout)||Object.keys(layout).some(k=>!keys.includes(k)))throw Error('Unknown layout column')
    const align=[]
    const widths=header.map((key,i)=>{
      const spec=Object.hasOwn(layout,key)?layout[key]:{}
      if(!record(spec)||Object.keys(spec).some(k=>!['width','align'].includes(k)))
        throw TypeError('Invalid layout for '+key)
      const width=spec.width===undefined?data.reduce((w,r)=>Math.max(w,r[i].length),key.length):spec.width
      const side=spec.align===undefined?'left':spec.align
      if(!Number.isInteger(width)||width<key.length||!['left','right','center'].includes(side))
        throw RangeError('Check width and alignment for '+key)
      align.push(side)
      return width
    })
    if(widths.reduce((a,b)=>a+b,0)+3*(widths.length-1)>81)
      throw RangeError('Table is too wide. Set column widths or select fewer fields.')
    function line(row){
      return ' '+row.map((v,i)=>{
        const gap=widths[i]-v.length
        const left=align[i]==='right'?gap:align[i]==='center'?Math.floor(gap/2):0
        return (' '.repeat(left)+v).padEnd(widths[i])
      }).join(' | ')
    }
    const headers=['# '+title,line(header),'-'.repeat(line(header).length)]
    const lines=[]
    let remaining=0
    for(const [index,row] of data.entries()){
      const height=Math.max(1,...row.map((v,i)=>Math.ceil(v.length/widths[i])))
      if(height>capacity)throw RangeError('Row '+(index+1)+' exceeds one page')
      if(height>remaining){
        while(remaining>0){lines.push(' ');remaining--}
        lines.push(...headers)
        remaining=capacity
      }
      for(let j=0;j<height;j++)lines.push(line(row.map((v,i)=>v.slice(j*widths[i],(j+1)*widths[i]))))
      remaining-=height
      if(lines.length>1000*(capacity+3))throw RangeError('Report exceeds 1000 pages')
    }
    return lines
  }
  if(input?.sections===undefined)return api.write(format(input).join('\n'),false,paper)
  if(!Array.isArray(input.sections)||!input.sections.length||input.sections.length>1000)
    throw RangeError('Expected 1 to 1000 sections')
  const result=[]
  let total=0
  for(const section of input.sections){
    if(typeof section?.title!=='string')throw TypeError('Expected a section title')
    const text='#'+format(section).join('\n')
    total+=text.length+1
    if(total>1048577)throw RangeError('Report exceeds 1 MiB')
    result.push(text)
  }
  return api.write(result.join('\n'),true,paper)
}
