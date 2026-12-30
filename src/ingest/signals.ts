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

// A statement of payment is weaker than a confirmed settlement if the
// same note reports a partial payment, a disputed claim or a reversal.
export function depositOutcome(text: string): 'confirmed' | 'verify' | 'open' {
  const disputed =
    /\b(?:claims?|says?|disput\w*|revers\w*|partial\w*|in part|balance (?:due|outstanding)|unconfirmed|unable to verify|refund\w*)\b/i
  if (disputed.test(text)) return 'verify'
  if (/no deposit|declined|未收|没收|未付|尚未|没有|has yet to be/i.test(text)) return 'open'
  const recorded =
    /\bdeposit (?:(?:was|is|has been|now|fully) ){0,3}(?:taken|paid|collected|settled|received)\b/i
  const received =
    /\b(?:paid|collected|settled|received) (?:the )?(?:(?:[A-Z]{3} |[$€£])?[\d,.]+ )?deposit\b/i
  return recorded.test(text) || received.test(text) || /已收(?:取)?押金|押金已付/i.test(text)
    ? 'confirmed'
    : 'open'
}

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
