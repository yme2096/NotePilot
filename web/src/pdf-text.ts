// jsPDF standard fonts are WinAnsi. Normalize common English typographic
// punctuation instead of rejecting our own generated headings or bullets.
// Other scripts require an embedded Unicode font; don't silently corrupt them.
export function pdfText(text:string) {
  const safe=text.replace(/[\u2010-\u2015]/g,'-').replace(/[\u2018\u2019\u201A\u201B]/g,"'").replace(/[\u201C\u201D\u201E\u201F]/g,'"').replace(/\u2026/g,'...').replace(/\u2022/g,'-').replace(/\u00A0/g,' ')
  if(/[^\x00-\xff]/.test(safe))throw new Error('Use DOCX or Markdown for text that requires Unicode PDF fonts.')
  return safe
}
