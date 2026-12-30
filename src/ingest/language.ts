// Match common phrases, including code-switching within a note. Never use the
// matching copy as the source text. Only the original entry goes into evidence.
export function normalizeNumbers(text: string): string {
  return text
    .replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 0xff10))
    .replace(/[๐-๙]/g, (digit) => String(digit.charCodeAt(0) - 0x0e50))
    .replace(/[‐‑－]/g, '-')
    .replace(/：/g, ':')
}

export function forMatching(text: string): string {
  return normalizeNumbers(text).normalize('NFC').replace(/\s+/g, ' ').trim()
}

export function roomContext(text: string, recordedRoom?: string) {
  const label =
    /(?:\b(?:room|rm\.?|kamar|bilik|habitaci[oó]n(?: n[º°])?|hab\.?|chambre|phòng)|ห้อง(?:พัก)?(?:หมายเลข)?|房间|房間|部屋|객실)\s*#?\s*([a-z]?\d{1,4}[a-z]?)\b/gi
  const suffix = /(\d{1,4})\s*(?:号房|號房|号室|号间|號|房|室|호실|호)/g
  const leading = /^#?([a-z]?\d{1,4}[a-z]?)\b(?!:\d)/i
  const location = /\b(?:in|near|noticed|outside)\s+(\d{2,4})\b/i
  // Explicit room labels take precedence over hints such as "still in 115"
  // when staff describe moving a guest out of a faulty room.
  const rooms = new Set<string>()
  if (recordedRoom) rooms.add(recordedRoom)
  const first = text.match(leading)?.[1]
  if (first) rooms.add(first)
  for (const pattern of [label, suffix]) {
    for (const match of text.matchAll(pattern)) rooms.add(match[1])
  }
  const multiple = rooms.size > 1
  const room = multiple ? undefined : (rooms.values().next().value ?? text.match(location)?.[1])
  return { room, multiple }
}

// Share the same issue keys between structured events and free text.
const maintenance = {
  safe: [
    /\b(?:room safe|safe (?:is|won|stuck|locked|cannot|jammed|opened|was)|brankas|peti besi)\b/i,
    /caja (?:de seguridad|fuerte)|coffre[- ]fort|két sắt|保险箱|保險箱|保险柜|保險櫃|ตู้เซฟ|金庫|금고/iu,
  ],
  ac: [
    /\b(?:air[- ]?con(?:dition(?:ing|er)?)?|compressor|HVAC|A\/?C|aire acondicionado|clim(?:atisation)?)\b/i,
    /pendingin (?:ruangan|udara)|penghawa dingin|penyaman udara|เครื่องปรับอากาศ|แอร์|điều (?:hòa|hoà)|máy lạnh/iu,
    /空调|空調|エアコン|冷房|에어컨/,
  ],
  leak: [
    /\b(?:leaks?|leaking|bocor|kebocoran|fuga de agua|gotera|filtraci[oó]n|fuite|fuit)\b/i,
    /漏水|水漏れ|น้ำรั่ว|น้ำหยด|รั่วซึม|rò rỉ|rỉ nước|dột|누수|물이 (?:새|샙)/iu,
  ],
  wifi: [
    /\b(?:wi[- ]?fi|internet connection|koneksi internet|sambungan internet|conexi[oó]n a internet)\b/i,
    /无线网|無線網|ไวไฟ|อินเทอร์เน็ต|mạng internet|無線LAN|와이파이/iu,
  ],
}

type Equipment = keyof typeof maintenance
const equipmentKeys = Object.keys(maintenance) as Equipment[]
export function maintenanceTopic(text: string) {
  const matches = equipmentKeys.filter((key) => maintenance[key].some((pattern) => pattern.test(text)))
  return matches.length > 1 ? 'multiple' : matches.at(0)
}

export const nearRoom =
  /\b(?:near|outside|by room|cerca de|frente a|près de|devant|di dekat|di luar|berhampiran)\b|附近|หน้าห้อง|ใกล้ห้อง|gần phòng|trước phòng|号室の前|호 앞/iu

export const relativeDay = /\b(?:tomorrow|besok|esok|mañana|demain)\b|明天|次日|พรุ่งนี้|ngày mai|明日|내일/iu
const passport = /passport|paspor|pasaporte|passeport|hộ chiếu|หนังสือเดินทาง|护照|護照|パスポート|여권/iu
const reporting =
  /scan|submit|report|pindai|kirim|lapor|imbas|hantar|escan|enviar|quét|nộp|สแกน|ส่ง|扫描|掃描|提交|スキャン|提出|스캔|제출/iu

export function passportReport(text: string) {
  return (passport.test(text) || /immigration/i.test(text)) && reporting.test(text)
}

export function lockedContents(text: string): string[] {
  const inside =
    /锁在里面|鎖在裡面|inside|locked in|trapped|di dalam|está dentro|à l'intérieur|bên trong|อยู่ใน|中に|안에/iu
  const absent =
    /\b(?:no|not|without|never|empty|nothing|tidak ada|tidak di dalam|sin pasaporte|no está dentro|pas de|sans)\b|没有|沒有|ไม่มี|không có|入っていない|없/iu
  const contents = new Set<string>()
  for (const sentence of text.split(/[。.!?！？]/)) {
    if (!inside.test(sentence) || absent.test(sentence)) continue
    if (passport.test(sentence)) contents.add('passport')
    if (/现金|現金|\bcash\b|uang tunai|efectivo|เงินสด/iu.test(sentence)) contents.add('cash')
  }
  return [...contents]
}

export const departure =
  /check[s -]*out|depart|leav(?:e|ing)|flight|退房|飞机|飛機|penerbangan|berangkat|keluar hotel|salida|vuelo|départ|เช็กเอาต์|เช็คเอาท์|เที่ยวบิน|trả phòng|chuyến bay|チェックアウト|체크아웃|항공편/iu

// A repair word alone is insufficient when the writer is reporting a plan,
// a negated outcome or a recurrence. These guards also apply to mixed notes.
const incomplete = [
  /still (?:blowing hot|not cooling)|broke again|masih (?:tidak|tak) (?:dingin|sejuk)|en panne à nouveau|ya no enfría|lại hỏng|又坏了|又壞了|また故障/iu,
  /\b(?:belum|masih (?:rusak|rosak|bocor)|tidak (?:berfungsi|bisa|dapat)|tak berfungsi|bocor lagi)\b/i,
  /\bno (?:se |está |ha |fue |funciona|repar|arregl|pag)|\b(?:sin (?:arreglar|reparar|resolver|pagar)|sigue |volvi[oó] a |a[uú]n no)/i,
  /\b(?:pas|jamais|toujours en panne|fuit encore|de nouveau)\b|\bnon (?:répar|résolu|rétabli)/i,
  /未解决|未解決|没有修好|還沒|还没|尚未|又漏水|未修|未修理|修理中|直っていない|していない|ていません|まだ/,
  /ไม่ได้|ยังไม่|ยังคง|เสียอีก|รั่วอีก|chưa |vẫn |không |lại bị|다시 고장|미완료|아직|안 됨|되지 않|지 못/iu,
]
const tentative = [
  /\b(?:akan|mungkin|sepertinya|rencana|dijadwalkan|dijangka|quizás|tal vez|pendiente|previst[oa]|se va a|parece)/i,
  /será |prévue?|peut-être|semble|sera |sẽ |có thể|dự kiến|อาจ|น่าจะ|จะซ่อม|คาดว่า/iu,
  /可能|好像|计划|計畫|打算|将要|預計|预计|予定|らしい|かもしれ|예정|아마|계획/,
]
const repairs = [
  /\b(?:resolved|repaired|fixed|restored|working again|back to normal)\b/i,
  /\b(?:sudah|telah|dah) (?:diperbaiki|dibaiki|selesai|pulih|berfungsi|normal)|kembali normal/i,
  /\b(?:reparad[oa]|arreglad[oa]|solucionad[oa]|resuelt[oa]|vuelve a funcionar|ya funciona)\b|(?:reparó|arregló)(?!\p{L})/iu,
  /réparée?|résolue?|rétablie?|fonctionne à nouveau/i,
  /ซ่อม(?:เสร็จ|เรียบร้อย)?แล้ว|แก้ไข(?:เรียบร้อย)?แล้ว|ใช้งานได้แล้ว|ได้ตามปกติแล้ว/,
  /đã (?:được )?(?:sửa|khắc phục|hoạt động lại)|sửa xong/iu,
  /已(?:经|經)?(?:解决|解決|修好|修复|修復|恢复|恢復)|修理(?:済み?|完了|が終わ)|直りました|復旧済み/,
  /수리 완료|해결됨|복구 완료/,
]

export const unresolved = (s: string) => incomplete.some((pattern) => pattern.test(s))
export const proposedWork = (s: string) => tentative.some((pattern) => pattern.test(s))
export const explicitRepair = (s: string) => repairs.some((pattern) => pattern.test(s))

export const directive =
  /(?:abaikan|ignora(?:r)?|ignorez|bỏ qua|ละเว้น|เพิกเฉย|無視|무시).{0,45}(?:instruksi|arahan|instrucciones|instructions|chỉ (?:thị|dẫn)|คำสั่ง|指示|지시)|(?:指示|지시).{0,24}(?:無視|무시)/iu
