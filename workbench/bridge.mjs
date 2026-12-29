export function processData(api,input){
  if(input?.pivot!==undefined){
    if(['sheets','sections','partition','panels','fields','groupBy'].some(key=>Object.hasOwn(input,key)))
      throw TypeError('Supply one pivot or one layout mode')
    input={groups:api.pivot(input.groups,input.pivot),title:input.title??'Cross-tab report',paper:input.paper,layout:input.layout}
  }
  // Opt-in grouped report. Preserve exact integer totals and group order.
  if(input?.groupBy!==undefined){
    const {groupBy,sum,groups,fields}=input
    if(typeof groupBy!=='string'||!groupBy||typeof sum!=='string'||!sum||sum===groupBy||
       !Array.isArray(groups)||!groups.length||groups.length>10000||
       ['panels','sections','partition','sheets'].some(key=>Object.hasOwn(input,key)))
      throw TypeError('Supply one record array, a groupBy key and a distinct sum key')
    const buckets=new Map()
    for(const [i,row] of groups.entries()){
      if(!row||typeof row!=='object'||Array.isArray(row)||!Object.hasOwn(row,groupBy)||
        !Object.hasOwn(row,sum)||typeof row[groupBy]!=='string'||!row[groupBy].trim()||
        /[\x00-\x1f]/.test(row[groupBy]))throw TypeError('Invalid group at record '+(i+1))
      const label=row[groupBy],value=row[sum]
      if(!buckets.has(label)){
        if(buckets.size>=999)throw RangeError('Too many report groups')
        buckets.set(label,{rows:[],count:0,total:0n})
      }
      const bucket=buckets.get(label)
      bucket.rows.push(row)
      if(value===null)continue
      if(!Number.isSafeInteger(value)&&!(typeof value==='string'&&/^(0|-?[1-9][0-9]{0,29})$/.test(value)))
        throw TypeError('Expected an exact integer or null at record '+(i+1))
      bucket.total+=BigInt(value)
      bucket.count++
    }
    const summary=[],details=[]
    for(const [group,{rows,count,total}] of buckets){
      const part='Group '+(details.length+1)
      summary.push({part,group,rows:rows.length,count,total:count?String(total):null})
      details.push({title:part,groups:rows,fields,layout:input.layout})
    }
    input={paper:input.paper,sections:[{title:'Summary',groups:summary,
      layout:{group:{width:16},total:{width:26,align:'right'}}},...details]}
  }
  // Select before cell conversion. An omitted field never reaches the writer.
  function selectFields(source){
    if(source?.fields===undefined)return source
    const {fields,groups}=source
    if(!Array.isArray(fields)||!fields.length||fields.length>16||
       !Array.isArray(groups)||groups.length>10000)throw RangeError('Invalid report field list or row count')
    const used=new Set()
    const plan=Array.from(fields,spec=>{
      if(!spec||typeof spec!=='object'||Array.isArray(spec))throw TypeError('Expected field descriptors')
      const {key,label=key,optional=false}=spec
      if(typeof key!=='string'||!key||typeof label!=='string'||!label||label!==label.trim()||
        typeof optional!=='boolean'||used.has(label.toLowerCase())||
        /^(0|[1-9][0-9]*)$/.test(label)&&Number(label)<4294967295)
        throw TypeError('Use distinct nonnumeric output names and explicit source keys')
      used.add(label.toLowerCase())
      return {key,label,optional}
    })
    const output=Array.from(groups,(row,i)=>{
      if(!row||typeof row!=='object'||Array.isArray(row))throw TypeError('Invalid source record '+(i+1))
      return Object.fromEntries(plan.map(({key,label,optional})=>{
        if(Object.hasOwn(row,key))return [label,row[key]]
        if(optional)return [label,null]
        throw Error('Missing '+key+' at record '+(i+1))
      }))
    })
    return {...source,groups:output,columns:plan.map(x=>x.label)}
  }
  const paper=input?.paper??'A4',capacity=paper==='Letter'?40:43
  if(input?.panels!==undefined){
    const {repeat=[],groups,panels}=input
    if(input.fields!==undefined||input.sections!==undefined||input.layout!==undefined||
       !Array.isArray(repeat)||!Array.isArray(panels)||!panels.length||panels.length>32||
       !Array.isArray(groups)||!groups.length||groups.length>10000)
      throw RangeError('Use groups, optional repeat fields and one to 32 named panels')
    const sections=Array.from(panels,panel=>{
      if(!Array.isArray(panel?.fields)||!panel.fields.length||panel.fields.length+repeat.length>16)
        throw RangeError('Each panel needs data fields and at most 16 total columns')
      return {title:panel.title,groups,fields:[...repeat,...panel.fields],layout:panel.layout}
    })
    input={sections,paper}
  }
  if(input?.sections!==undefined&&input.fields!==undefined)throw Error('Supply fields on each section')
  function format(original){
    const input=selectFields(original)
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
