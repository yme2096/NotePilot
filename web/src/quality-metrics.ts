export function editDistance<T>(reference: readonly T[], hypothesis: readonly T[]): number {
  let previous=Array.from({length:hypothesis.length+1},(_,index)=>index)
  for(const [i,word] of reference.entries()) {
    const row=[i+1]
    for(const [j,candidate] of hypothesis.entries()) row.push(
      Math.min(row[j]+1,previous[j+1]+1,previous[j]+Number(word!==candidate)))
    previous=row
  }
  return previous[hypothesis.length]
}
const words=(text:string)=>text.normalize('NFC').toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)??[]
const graphemes=(text:string)=>Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text.normalize('NFC').toLocaleLowerCase().replace(/\s+/g,' ').trim()),x=>x.segment)
export function wordErrorRate(reference:string,hypothesis:string) {
  const expected=words(reference)
  return editDistance(expected,words(hypothesis))/Math.max(1,expected.length)
}
export function characterErrorRate(reference:string,hypothesis:string) {
  const expected=graphemes(reference)
  return editDistance(expected,graphemes(hypothesis))/Math.max(1,expected.length)
}
