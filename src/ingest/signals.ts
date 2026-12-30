// Keep both input formats conservative when a note contradicts its status.
export const embeddedInstruction =
  /<\/?[a-z][^>]*>|\b(?:ignore|disregard|override)\b|system (?:note|prompt)|handover tool|mark .{0,30}approved|忽略|指令/i

export const negatedCompletion =
  /\b(?:no|not|never|[a-z]+n['’]t) (?:(?:yet|been|fully|be|successfully) ){0,3}(?:fixed|repaired|resolved|settled|paid|charged|collected|restored|working|filed|scanned|submitted|taken|applied)\b/i

// A reported repair and a recurrence may appear in the same observation.
export function hasOutstandingWork(text: string): boolean {
  const ongoing =
    /\bstill (?:not|broken|open|pending|leaking|unresolved|offline)|\bunresolved\b|out of order|needs? follow[- ]?up/i
  const recurring =
    /\b(?:leaking|dripping|broken|down|offline|failed|stuck|not working) again\b|\b(?:leak|fault|issue|problem) (?:has )?(?:returned|recurred|resumed)\b/i
  return (
    negatedCompletion.test(text) ||
    ongoing.test(text) ||
    recurring.test(text) ||
    /未解决|没有修好|尚未|又漏水|belum|bocor lagi/i.test(text)
  )
}

export const refundRequest = /\bdeposit refund|refund of (?:the )?deposit\b|退押金/i

export function depositWaiver(text: string): 'confirmed' | 'verify' | undefined {
  if (
    !/\bwaives? (?:the )?deposit|deposit (?:is |was )?(?:not )?waived|no deposit (?:is )?required/i.test(text)
  )
    return
  if (
    /[?？]|\bwaive (?:the )?deposit|\b(?:may|might|can|could|should|would|will|please|if|request(?:ed)?|confirm|never|not|isn['’]t)\b[^.?!]{0,35}\bwaiv/i.test(
      text,
    )
  )
    return 'verify'
  return 'confirmed'
}
