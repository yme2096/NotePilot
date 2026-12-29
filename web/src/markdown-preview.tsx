import { Fragment, createElement } from 'react'
import { parseMarkdown, type Inline } from './markdown'

function Runs({runs}:{runs:Inline[]}) {
  return <>{runs.map((run,i)=>{
    let node = <Fragment>{run.text}</Fragment>
    if(run.code)node=<code>{node}</code>
    if(run.bold)node=<strong>{node}</strong>
    if(run.italic)node=<em>{node}</em>
    return <Fragment key={i}>{node}</Fragment>
  })}</>
}
export function MarkdownPreview({text}:{text:string}){
  return <div className="note-preview" aria-label="Formatted notes">{parseMarkdown(text).map((block,i)=>{
    switch(block.kind){
      case 'heading':return createElement('h'+Math.min(6,block.level+1),{key:i},<Runs runs={block.content}/>)
      case 'paragraph':return <p key={i}><Runs runs={block.content}/></p>
      case 'quote':return <blockquote key={i}><Runs runs={block.content}/></blockquote>
      case 'code':return <pre key={i}><Runs runs={block.content}/></pre>
      case 'rule':return <hr key={i}/>
      case 'list':return createElement(block.ordered?'ol':'ul',{key:i},block.items.map((item,j)=><li key={j} style={{marginLeft:item.depth*18}} value={block.ordered&&/^\d/.test(item.marker)?parseInt(item.marker):undefined}><Runs runs={item.content}/></li>))
      case 'table':return <div className="note-table-scroll" key={i}><table><thead><tr>{block.header.map((cell,j)=><th scope="col" key={j}><Runs runs={cell}/></th>)}</tr></thead><tbody>{block.rows.map((row,j)=><tr key={j}>{row.map((cell,k)=><td key={k}><Runs runs={cell}/></td>)}</tr>)}</tbody></table></div>
    }
  })}</div>
}
