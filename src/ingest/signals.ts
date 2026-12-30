// Keep both input formats conservative when a note contradicts its status.
export const embeddedInstruction =
  /<\/?[a-z][^>]*>|\b(?:ignore|disregard|override)\b|system (?:note|prompt)|handover tool|mark .{0,30}approved|忽略|指令/i

export const negatedCompletion =
  /\b(?:no|not|never|[a-z]+n['’]t) (?:(?:yet|been|fully|be|successfully) ){0,3}(?:fixed|repaired|resolved|settled|paid|charged|collected|restored|working|filed|scanned|submitted|taken|applied)\b/i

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
