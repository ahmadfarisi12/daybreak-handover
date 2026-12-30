import {
  departure,
  directive,
  explicitRepair,
  forMatching,
  lockedContents,
  maintenanceTopic,
  nearRoom,
  passportReport,
  proposedWork,
  relativeDay,
  roomContext,
} from './language.ts'
import type { Fact, Priority } from '../domain/model.ts'
import {
  depositMention,
  depositOutcome,
  depositWaiver,
  embeddedInstruction,
  hasOutstandingWork,
  negatedCompletion,
  refundRequest,
} from './signals.ts'

type Entry = Pick<Fact, 'id' | 'day' | 'time' | 'source' | 'line'>

function assessOutcome(s: string, day: string) {
  const flags: string[] = []
  // "Will be fixed" and "may be charged" describe intentions, not outcomes.
  const proposed =
    /\b(?:will|would|may|might|should|could|to be|planned|proposed|scheduled|if)\b.{0,50}\b(?:resolved|repaired|fixed|restored|charged|collected|paid|settled|received|taken|applied|submitted|filed)\b/i.test(
      s,
    )
  const uncertain =
    proposed ||
    proposedWork(s) ||
    /\b(?:assumed?|probably|guess|maybe|unverified|apparently)\b|[?？]/i.test(s)
  const open = hasOutstandingWork(s)
  const done = explicitRepair(s)
  const closed = done && !open && !uncertain
  if (uncertain) flags.push('Outcome unconfirmed.')
  if (done && open && !negatedCompletion.test(s)) {
    flags.push('Conflicting status. Confirm the outcome before closing.')
  }
  if (relativeDay.test(s) && departure.test(s)) {
    flags.push('Departure date unclear in the log for ' + day + '. Verify the booking and current status.')
  }

  return { flags, open, done, closed, uncertain }
}

function safeReport(s: string, excerpt: string) {
  const stuck =
    /打不开|打不開|won.t open|jammed|stuck|cannot open|无法打开|锁在|(?:tidak|belum) (?:bisa|boleh) dibuka|no se puede abrir|no abre|ne s'ouvre pas|เปิดไม่ได้|không mở được|開かない|열리지 않/iu.test(
      s,
    )
  const contents = stuck ? lockedContents(s) : []
  let detail = stuck ? 'Safe access problem reported.' : excerpt
  if (contents.length) detail = 'Safe will not open. Reported inside — ' + contents.join(' and ') + '.'
  if (/重设密码也不行|reset (?:failed|did not work)/i.test(s)) detail += ' A code reset failed.'
  if (/退房|check[- ]?out/i.test(s) && /飞机|飛機|flight/i.test(s))
    detail += ' The guest mentioned checkout and a flight.'
  const opened =
    /safe (?:was )?opened|保险箱已(?:经)?打开|금고를? 열어 드렸|เปิดตู้เซฟได้แล้ว|se abrió la caja|金庫が開きました|brankas (?:sudah|berhasil) dibuka/i.test(
      s,
    ) && !/not|cannot|未|没有/i.test(s)
  const title = contents.includes('passport') ? 'Passport locked in safe' : 'Room safe'

  return { title, detail, opened, stuck }
}

function noShowReport(s: string, excerpt: string, uncertain: boolean) {
  const paid =
    /收了|已(?:经)?(?:收取|扣款|扣费)|扣了|\bcharged\b|charge (?:was )?applied|fee collected/i.test(s)
  const dispute = /disput|challeng|有异议|投诉/i.test(s)
  const reversal = /revers(?:ed|al)|refund|撤销|退款/i.test(s)
  const applied = paid && !reversal && !uncertain && !/未收|没收|didn.t|not .*charg|not .*applied/i.test(s)
  const one = /一晚|\b(?:one|1)[- ]night/i.test(s)
  const detail =
    applied && !dispute ? (one ? 'One night charged for the no-show.' : 'No-show charge applied.') : excerpt

  return { dispute, reversal, detail, charged: applied && !dispute }
}

function airConditioningReport(s: string, day: string, excerpt: string) {
  let detail = excerpt
  if (/compressor/i.test(s) && /part needs to be ordered/i.test(s)) {
    detail = 'Maintenance reports a compressor fault. A part needs to be ordered.'
    if (/out of order/i.test(s)) detail += ' Room remains out of order.'
    const moved = s.match(/guest.{0,60}still in (\d{2,4})\b/i)
    if (moved) detail += ' The guest was reported in room ' + moved[1] + ' on ' + day + '.'
  }

  return detail
}

// Each note belongs to at most one known issue. A missing location
// must never close another room's case.
export function classify(entry: Entry, input: string): Fact {
  const s = forMatching(input)
  const { room, multiple } = roomContext(s)
  const review = (flags: string[]): Fact => ({
    ...entry,
    room,
    flags,
    key: entry.id,
    closed: false,
    priority: 'pending',
    title: 'Review staff note',
    detail: 'See the original log entry.',
    action: 'Verify the details with the desk.',
  })
  if (embeddedInstruction.test(s) || directive.test(s))
    return review(['Embedded instructions or markup. No authority to act.'])

  const { flags, open, done, closed, uncertain } = assessOutcome(s, entry.day)
  const equipment = maintenanceTopic(s)
  if (multiple && equipment)
    return review([...flags, 'Multiple rooms mentioned. Confirm which room each update applies to.'])
  if (equipment === 'multiple' || (equipment && depositMention.test(s)))
    return review([...flags, 'Multiple issues in one entry. Check each outcome separately.'])

  const excerpt = 'Log for ' + entry.day + ' — ' + input.replace(/\s+/g, ' ')

  function issue(
    topic: string,
    title: string,
    detail: string,
    action: string,
    priority: Priority = 'pending',
    complete = false,
  ): Fact {
    if (!room && topic !== 'passport' && topic !== 'coffee') {
      flags.push('Room unknown.')
      complete = false
    }
    const key = topic === 'passport' ? topic : topic + ':' + (room || entry.id)
    return {
      ...entry,
      room,
      flags,
      key,
      title,
      detail,
      closed: complete,
      priority: complete ? 'fyi' : priority,
      action: complete ? undefined : action,
    }
  }

  if (equipment === 'safe') {
    const { title, detail, opened, stuck } = safeReport(s, excerpt)
    return issue(
      'safe',
      title,
      detail,
      'Contact the guest and arrange urgent help from maintenance or the safe provider.',
      'act',
      (done || opened) && !open && !uncertain && !stuck,
    )
  }
  if (/\bno[- ]?show\b|未入住/i.test(s)) {
    const { detail, dispute, reversal, charged } = noShowReport(s, excerpt, open || uncertain)
    if (reversal) flags.push('Verify the final charge and any reversal with finance.')
    return issue(
      'noshow',
      dispute ? 'Disputed no-show charge' : 'No-show charge',
      detail,
      'Check the payment record and booking terms before any adjustment.',
      dispute ? 'act' : 'pending',
      charged,
    )
  }
  if (equipment === 'ac') {
    return issue(
      'ac',
      'Air conditioning',
      airConditioningReport(s, entry.day, excerpt),
      'Confirm repair and room availability with maintenance.',
      'act',
      closed,
    )
  }
  if (equipment === 'leak') {
    const near = !!room && nearRoom.test(s)
    const detail =
      /got worse/i.test(s) && /still not fixed/i.test(s)
        ? 'The leak worsened and was still unresolved at shift end.'
        : excerpt
    const leak = issue(
      'leak',
      near ? 'Leak near room ' + room : 'Water leak',
      detail,
      'Check the area and follow up with maintenance.',
      'act',
      closed,
    )
    return near ? { ...leak, room: undefined } : leak
  }
  if (equipment === 'wifi') {
    const detail =
      /kept dropping/i.test(s) && uncertain ? 'Intermittent Wi-Fi reported. No confirmed fix.' : excerpt
    return issue('wifi', 'Wi-Fi', detail, 'Check whether service was restored.', 'pending', closed)
  }
  if (
    /in[- ]house|checked out early|still registered|仍在住/i.test(s) &&
    /door ajar|no luggage|vacant|empty|checked out early|没人/i.test(s)
  ) {
    flags.push('Occupancy unclear. An early checkout is unconfirmed.')
    const detail =
      /in[- ]house/i.test(s) && /door ajar/i.test(s) && /no luggage/i.test(s)
        ? 'System shows in-house. Staff found the door ajar and no luggage.'
        : excerpt
    return issue(
      'stay',
      'Verify occupancy',
      detail,
      'Reconcile the room status before further billing.',
      'act',
    )
  }
  if (refundRequest.test(s))
    return issue('checkout', 'Deposit refund', excerpt, 'Verify the refund status.', 'act')
  const waiver = depositWaiver(s)
  if (waiver) {
    const confirmed = waiver === 'confirmed' && !uncertain
    if (!confirmed) flags.push('Deposit waiver unconfirmed.')
    return issue(
      'deposit',
      confirmed ? 'Deposit waived' : 'Verify deposit terms',
      excerpt,
      'Confirm the rate conditions before any payment.',
      'pending',
      confirmed,
    )
  }
  if (
    /late check[- ]?in|checked in|late arrival|已入住/i.test(s) &&
    /all fine|smooth|deposit taken|一切正常/i.test(s) &&
    !open
  ) {
    return issue('stay', 'Check-in', excerpt, 'Verify the arrival record.', 'pending', !uncertain)
  }
  if (depositMention.test(s)) {
    const outcome = depositOutcome(s)
    if (outcome === 'verify') flags.push('Verify the amount and payment status with finance.')
    return issue(
      'deposit',
      'Deposit',
      /no deposit on file/i.test(s) ? 'No deposit on file.' : excerpt,
      'Check the payment record and outstanding balance before any collection.',
      'pending',
      outcome === 'confirmed' && !open && !uncertain,
    )
  }
  if (passportReport(s)) {
    const filed = /(?:all|backlog).{0,60}(?:submitted|filed|已提交)/i.test(s) && !/not |never |未|没/i.test(s)
    return issue(
      'passport',
      'Passport reporting',
      excerpt,
      'Verify outstanding scans and submissions.',
      'act',
      filed && !open && !uncertain,
    )
  }
  if (/coffee (?:machine|maker)|咖啡机/i.test(s)) {
    return issue(
      'coffee',
      'Coffee machine',
      /acting up/i.test(s) ? 'A fault was reported.' : excerpt,
      'Ask the day team to check the machine.',
      'pending',
      closed,
    )
  }
  if (room && /มีปัญหา|ada masalah|hay un problema|có vấn đề|有问题|問題があります/i.test(s)) {
    return {
      ...review([...flags, 'Type of problem missing.']),
      title: 'Room issue',
      detail: 'Staff reported a problem. Verify the details before assigning it.',
    }
  }
  return review([...flags, 'Unclassified entry. Check the original wording.'])
}
