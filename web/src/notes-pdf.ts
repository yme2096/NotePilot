import { jsPDF } from 'jspdf'
import { parseMarkdown, pdfFilename, type Inline } from './markdown'
import { pdfText } from './pdf-text'
import { clock } from './notes'

type PdfInput = {title:string;created:string;duration:number;mode:string;markdown:string}
type Run = Inline & {width:number}
type Line = Run[]
const ptmm=25.4/72
const palette = {ink:[28,39,48] as const, muted:[89,100,110] as const, accent:[34,83,67] as const, line:[214,222,222] as const, tint:[241,246,244] as const}
const stripControls=(text:string)=>text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'').replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g,' ')
const style=(run:Inline)=>run.bold&&run.italic?'bolditalic':run.bold?'bold':run.italic?'italic':'normal'
const font=(run:Inline)=>run.code?'courier':'helvetica'
const cssFont=(run:Inline,size:number)=>((run.italic?'italic ':'')+(run.bold?'bold ':'')+(size*96/72)+'px '+(run.code?'monospace':'Arial, sans-serif'))

// Use the existing PDF library. For glyphs outside its standard WinAnsi font,
// draw the affected run with the browser's font fallback to avoid corrupt text.
// English/Latin text stays searchable and selectable.
export function createNotesPdf(input:PdfInput):Blob {
  const doc=new jsPDF({unit:'mm',format:'a4',compress:true})
  const pw=doc.internal.pageSize.getWidth(),ph=doc.internal.pageSize.getHeight()
  const left=17,right=17,maxWidth=pw-left-right,top=17,bottom=ph-20
  let y=top
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d')
  if(!ctx)throw new Error('Browser PDF text rendering is unavailable.')
  function standard(text:string):string|null {
    try{return pdfText(stripControls(text))}catch{return null}
  }
  function select(run:Inline,size:number){doc.setFont(font(run),style(run));doc.setFontSize(size)}
  function measure(run:Inline,size:number){
    const text=stripControls(run.text), normal=standard(text)
    if(normal!==null){select(run,size);return doc.getTextWidth(normal)}
    ctx!.font=cssFont(run,size)
    return ctx!.measureText(text).width*25.4/96
  }
  function drawRun(run:Run,x:number,baseline:number,size:number,color:readonly [number,number,number]){
    const text=stripControls(run.text)
    if(!text)return
    const normal=standard(text)
    if(normal!==null){
      select(run,size);doc.setTextColor(...color);doc.text(normal,x,baseline);return
    }
    const scale=3, fontPx=size*96/72
    ctx!.font=cssFont(run,size)
    const metrics=ctx!.measureText(text), ascent=Math.max(fontPx,metrics.actualBoundingBoxAscent||0),descent=Math.max(fontPx*.35,metrics.actualBoundingBoxDescent||0)
    canvas.width=Math.max(1,Math.ceil((metrics.width+2)*scale))
    canvas.height=Math.max(1,Math.ceil((ascent+descent+2)*scale))
    ctx!.scale(scale,scale);ctx!.font=cssFont(run,size);ctx!.fillStyle='rgb('+color.join(',')+')';ctx!.textBaseline='alphabetic';ctx!.fillText(text,0,ascent)
    doc.addImage(canvas.toDataURL('image/png'),'PNG',x,baseline-ascent*25.4/96,canvas.width/scale*25.4/96,canvas.height/scale*25.4/96,undefined,'FAST')
  }
  function wrap(runs:Inline[],width:number,size:number):Line[]{
    const lines:Line[]=[];let line:Line=[],used=0
    const finish=()=>{while(line.length&&/^\s+$/.test(line.at(-1)!.text))line.pop();lines.push(line);line=[];used=0}
    const append=(run:Inline)=>{
      const w=measure(run,size)
      if(w>width){
        // Break only an overlong token (e.g. a URL or long code identifier).
        let part=''
        for(const ch of Array.from(run.text)){
          if(part && measure({...run,text:part+ch},size)>width){append({...run,text:part});part=ch}else part+=ch
        }
        if(part){
          if(measure({...run,text:part},size)>width){
            if(line.length)finish();line.push({...run,text:part,width:width});used=width
          }else append({...run,text:part})
        }
        return
      }
      if(line.length&&used+w>width+0.001)finish()
      if(!line.length&&/^\s+$/.test(run.text))return
      line.push({...run,width:w});used+=w
    }
    for(const run of runs){
      for(const token of stripControls(run.text).replace(/\t/g,'    ').split(/(\n|[^\S\n]+)/).filter(Boolean)){
        if(token==='\n'){finish();continue}
        append({...run,text:token})
      }
    }
    if(line.length||!lines.length)finish()
    return lines
  }
  const lh=(size:number)=>size*ptmm*1.46
  function drawLine(line:Line,x:number,at:number,size:number,color:readonly [number,number,number]=palette.ink){
    let dx=x
    for(const run of line){drawRun(run,dx,at+size*ptmm*.98,size,color);dx+=run.width}
  }
  function page(){doc.addPage();y=top}
  function ensure(h:number){if(y+h>bottom && y>top+0.1)page()}
  function paragraph(runs:Inline[],size=11,opts:{indent?:number;color?:readonly [number,number,number];after?:number;before?:number;keepNext?:boolean;marker?:string}={}){
    const indent=opts.indent??0
    const lines=wrap(runs,maxWidth-indent,size),lineH=lh(size)
    const before=opts.before??0
    ensure(before+lineH*(opts.keepNext?2:1))
    y+=before
    for(let i=0;i<lines.length;i++){
      ensure(lineH)
      if(i===0&&opts.marker){
        const marker={text:opts.marker,bold:true}
        if(opts.marker==='•'){doc.setFillColor(...(opts.color??palette.ink));doc.circle(left+indent-3,y+size*ptmm*.7,.6,'F')}
        else drawRun({...marker,width:measure(marker,size)},left+indent-5,y+size*ptmm*.98,size,opts.color??palette.ink)
      }
      drawLine(lines[i],left+indent,y,size,opts.color??palette.ink);y+=lineH
    }
    y+=opts.after??2.4
  }
  // Title and metadata are from the current recording, not AI-generated metadata.
  doc.setProperties({title:input.title+' - '+input.mode,subject:'NotePilot '+input.mode,creator:'NotePilot'})
  paragraph([{text:input.title||'Untitled session',bold:true}],21,{after:2,keepNext:true,color:palette.accent})
  const date=new Date(input.created)
  const dateText=Number.isNaN(date.getTime())?'Not specified':new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric'}).format(date)
  paragraph([{text:input.mode,bold:true}],12,{after:1,color:palette.ink})
  paragraph([{text:'Recorded: '+dateText+'  |  Duration: '+(input.duration>0?clock(input.duration):'Untimed transcript')}],10,{after:3,color:palette.muted})
  doc.setDrawColor(...palette.line);doc.line(left,y,pw-right,y);y+=5

  function renderTable(header:Inline[][],rows:Inline[][][]){
    const columns=header.length, size=9.2,lineH=lh(size),pad=2
    if(!columns)return
    const cw=maxWidth/columns
    const layout=(row:Inline[][],heading=false)=>row.map(cell=>wrap(cell.map(r=>heading?{...r,bold:true}:r),Math.max(1,cw-2*pad),size))
    const head=layout(header,true)
    const lineCount=(row:Line[][])=>Math.max(1,...row.map(c=>c.length))
    const headH=lineCount(head)*lineH+pad*2
    function part(row:Line[][],offset:number,count:number,heading:boolean){
      const height=count*lineH+2*pad
      if(heading){doc.setFillColor(...palette.tint);doc.rect(left,y,maxWidth,height,'F')}
      doc.setDrawColor(...palette.line);doc.setLineWidth(.18)
      for(let c=0;c<columns;c++){
        const x=left+c*cw
        doc.rect(x,y,cw,height)
        for(let n=0;n<count;n++){
          const line=row[c]?.[offset+n]
          if(line)drawLine(line,x+pad,y+pad+n*lineH,size,heading?palette.accent:palette.ink)
        }
      }
      y+=height
    }
    function repeatHeader(){
      // Repeat table headers when they fit; exceptionally tall headers are
      // themselves paginated once, not repeated indefinitely.
      if(headH+lineH+2*pad<=bottom-top){ensure(headH+lineH+2*pad);part(head,0,lineCount(head),true)}
    }
    function rowParts(row:Line[][],heading=false){
      let offset=0,total=lineCount(row)
      while(offset<total){
        let avail=Math.floor((bottom-y-2*pad)/lineH)
        if(avail<1){page();if(!heading)repeatHeader();avail=Math.max(1,Math.floor((bottom-y-2*pad)/lineH))}
        const count=Math.min(avail,total-offset)
        part(row,offset,count,heading);offset+=count
        if(offset<total){page();if(!heading)repeatHeader()}
      }
    }
    ensure(Math.min(headH+lineH+2*pad,bottom-top))
    rowParts(head,true)
    for(const row of rows)rowParts(layout(row))
    y+=4
  }
  for(const block of parseMarkdown(input.markdown)){
    switch(block.kind){
      case 'heading':paragraph(block.content.map(r=>({...r,bold:true})),block.level===1?17:block.level===2?14:12,{before:3,after:2,keepNext:true,color:palette.accent});break
      case 'paragraph':paragraph(block.content);break
      case 'quote':paragraph(block.content.map(r=>({...r,italic:true})),10,{indent:3,color:palette.muted,after:3});break
      case 'code':paragraph(block.content,9.5,{indent:3,after:3});break
      case 'list':for(const item of block.items)paragraph(item.content,11,{indent:6+item.depth*4,marker:item.marker==='•'?'•':item.marker,after:1.6});y+=1.2;break
      case 'table':renderTable(block.header,block.rows);break
      case 'rule':ensure(5);doc.setDrawColor(...palette.line);doc.line(left,y+1,pw-right,y+1);y+=5;break
    }
  }
  const pages=doc.getNumberOfPages()
  for(let p=1;p<=pages;p++){
    doc.setPage(p);doc.setDrawColor(...palette.line);doc.line(left,ph-15,pw-right,ph-15)
    doc.setFont('helvetica','normal');doc.setFontSize(9);doc.setTextColor(...palette.muted)
    doc.text('NotePilot',left,ph-10)
    doc.text('Page '+p+' of '+pages,pw-right,ph-10,{align:'right'})
  }
  return doc.output('blob')
}
export {pdfFilename}
