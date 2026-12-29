// Safe, deliberately limited Markdown shared by the preview and PDF.
// All HTML is literal text; nothing is inserted with innerHTML.
export type Inline = {text:string; bold?:boolean; italic?:boolean; code?:boolean}
export type Block =
  | {kind:'heading';level:number;content:Inline[]}
  | {kind:'paragraph'|'quote'|'code';content:Inline[]}
  | {kind:'list';ordered:boolean;items:{depth:number;marker:string;content:Inline[]}[]}
  | {kind:'table';header:Inline[][];rows:Inline[][][]}
  | {kind:'rule'}

const tick=String.fromCharCode(96)
export function parseInline(source:string):Inline[] {
  // Support the line breaks older generated Markdown may have used inside cells.
  source=source.replace(/<br\s*\/?>/gi,'\n')
  const out:Inline[]=[]
  let i=0, plain=''
  const flush=()=>{if(plain){out.push({text:plain});plain=''}}
  while(i<source.length){
    if(source[i]==='\\' && i+1<source.length && /[\\*_|#\[\]()]/.test(source[i+1])){plain+=source[i+1];i+=2;continue}
    const marker = ['**','__',tick,'*','_'].find(m=>source.startsWith(m,i) &&
      (m!=='_' || i===0 || !/\w/.test(source[i-1])))
    if(marker){
      const end=source.indexOf(marker,i+marker.length)
      if(end>i+marker.length && !/^\s|\s$/.test(source.slice(i+marker.length,end))){
        flush()
        const inner=source.slice(i+marker.length,end)
        if(marker===tick)out.push({text:inner,code:true})
        else{
          const styled=parseInline(inner)
          out.push(...styled.map(v=>({...v,...(marker.length===2?{bold:true}:{italic:true})})))
        }
        i=end+marker.length;continue
      }
    }
    // Display link labels, but no clickable untrusted or remote destinations.
    const link=/^\[([^\]\n]+)\]\(([^)\n]+)\)/.exec(source.slice(i))
    if(link){flush();out.push(...parseInline(link[1]));i+=link[0].length;continue}
    plain+=source[i++]
  }
  flush()
  return out
}

function cells(line:string):string[] {
  let s=line.trim()
  if(s.startsWith('|'))s=s.slice(1)
  if(s.endsWith('|') && !s.endsWith('\\|'))s=s.slice(0,-1)
  return s.split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|'))
}
const delimiter=(line:string)=>line.includes('|')&&cells(line).every(x=>/^:?-{3,}:?$/.test(x))&&cells(line).length>1
const isTable=(lines:string[],i:number)=>Boolean(lines[i]?.includes('|')&&lines[i+1]&&delimiter(lines[i+1])&&cells(lines[i]).length===cells(lines[i+1]).length)
const listMatch=(line:string)=>/^(\s*)([-+*]|\d+[.)])\s+(.+)$/.exec(line)
const headingMatch=(line:string)=>/^ {0,3}(#{1,6})\s+(.+)$/.exec(line)
const fence=(line:string)=>new RegExp('^\\s*(?:'+tick.repeat(3)+'|~~~)').test(line)
const rule=(line:string)=>/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)
const special=(lines:string[],i:number)=>isTable(lines,i)||Boolean(headingMatch(lines[i]??''))||Boolean(listMatch(lines[i]??''))||/^\s*>/.test(lines[i]??'')||fence(lines[i]??'')||rule(lines[i]??'')

export function parseMarkdown(source:string):Block[] {
  const lines=source.replace(/\r\n?/g,'\n').split('\n'), blocks:Block[]=[]
  let i=0
  while(i<lines.length){
    const line=lines[i]
    if(!line.trim()){i++;continue}
    const heading=headingMatch(line)
    if(heading){blocks.push({kind:'heading',level:heading[1].length,content:parseInline(heading[2].replace(/\s+#+\s*$/,''))});i++;continue}
    if(rule(line)){blocks.push({kind:'rule'});i++;continue}
    if(fence(line)){
      const body:string[]=[];i++
      while(i<lines.length&&!fence(lines[i]))body.push(lines[i++])
      if(i<lines.length)i++
      blocks.push({kind:'code',content:[{text:body.join('\n'),code:true}]});continue
    }
    if(isTable(lines,i)){
      const header=cells(line).map(parseInline);const rows:Inline[][][]=[];i+=2
      while(i<lines.length&&lines[i].trim()&&lines[i].includes('|')&&!headingMatch(lines[i])&&!listMatch(lines[i])){
        const row=cells(lines[i++])
        // Keep excess cells as visible data rather than silently dropping them.
        if(row.length>header.length)row.splice(header.length-1, row.length-header.length+1,row.slice(header.length-1).join(' | '))
        while(row.length<header.length)row.push('')
        rows.push(row.map(parseInline))
      }
      blocks.push({kind:'table',header,rows});continue
    }
    const item=listMatch(line)
    if(item){
      const ordered=/^\d/.test(item[2]),items:{depth:number;marker:string;content:Inline[]}[]=[]
      while(i<lines.length){
        const m=listMatch(lines[i])
        if(!m || (m[1].length===0 && /^\d/.test(m[2])!==ordered))break
        const value={depth:Math.min(4,Math.floor(m[1].replace(/\t/g,'  ').length/2)),marker:/^\d/.test(m[2])?m[2]:'•',content:parseInline(m[3])}
        items.push(value);i++
        // Indented continuation paragraphs belong to the same item.
        while(i<lines.length&&/^\s{2,}\S/.test(lines[i])&&!special(lines,i)){
          value.content.push({text:' '},...parseInline(lines[i++].trim()))
        }
      }
      blocks.push({kind:'list',ordered,items});continue
    }
    if(/^\s*>/.test(line)){
      const body:string[]=[]
      while(i<lines.length&&/^\s*>/.test(lines[i]))body.push(lines[i++].replace(/^\s*>\s?/,''))
      blocks.push({kind:'quote',content:parseInline(body.join('\n'))});continue
    }
    const body=[line];i++
    while(i<lines.length&&lines[i].trim()&&!special(lines,i))body.push(lines[i++])
    blocks.push({kind:'paragraph',content:parseInline(body.map(x=>x.endsWith('  ')?x.trimEnd()+'\n':x.trim()).join(' '))})
  }
  return blocks
}
export function plainText(runs:Inline[]):string{return runs.map(x=>x.text).join('')}
export function pdfFilename(title:string,mode:string){
  const clean=(s:string)=>s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,'_').replace(/^_+|_+$/g,'').slice(0,110)
  const base=clean(title.replace(/\.(?:wav|webm|weba|m4a|mp3|mp4|ogg|mov|aac|flac)$/i,''))||'NotePilot'
  return base+'_'+(clean(mode)||'Notes').replace(/(^|_)(\p{L})/gu,(_,p,c)=>p+c.toUpperCase())+'.pdf'
}
