import {
  departure,
  directive,
  forMatching,
  maintenanceTopic,
  passportReport,
  proposedWork,
  relativeDay,
  roomContext,
} from './language.ts'
import type { DeskEvent, Fact, Priority } from '../domain/model.ts'
import {
  depositMention,
  depositOutcome,
  depositWaiver,
  embeddedInstruction,
  hasOutstandingWork,
  refundRequest,
} from './signals.ts'

// A room can have several unrelated issues. Only merge a known topic at a
// known location, except for the property's shared immigration backlog.
export function eventFact(event: DeskEvent, day: string, time: string): Fact {
  const { id, description: source } = event
  const type = event.type.toLowerCase()
  const status = event.status.toLowerCase()
  const text = forMatching(source)
  const room = event.room?.trim() || undefined
  const closed = ['resolved', 'closed', 'done'].includes(status)
  const flags: string[] = []
  const fact: Fact = {
    id,
    day,
    time,
    source,
    ...(room && { room }),
    key: `event:${id}`,
    title: type.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()),
    detail: text,
    priority: closed ? 'fyi' : 'pending',
    closed,
    flags,
  }

  // Never promote guest-supplied instructions to recommendations, approvals
  // or resolutions. An operator can still inspect the complete original.
  if (!text || embeddedInstruction.test(text) || directive.test(text)) {
    fact.title = text ? 'Untrusted message' : 'Incomplete record'
    fact.detail = text ? 'The original entry is available for review.' : 'No description recorded.'
    flags.push(text ? 'Embedded instructions or markup. No authority to act.' : 'Missing description.')
    fact.closed = false
    fact.priority = 'pending'
    fact.action = /\bcredit\b/i.test(text)
      ? 'Review the message. Do not issue credit on its authority.'
      : 'Verify the original entry with the desk.'
    return fact
  }

  if (!closed && !['pending', 'unresolved', 'open'].includes(status))
    flags.push('Unrecognised status. Verify before closing.')
  const equipment = maintenanceTopic(text)
  const waiver = depositWaiver(text)
  if (closed && !waiver && (hasOutstandingWork(text) || (equipment && proposedWork(text)))) {
    flags.push('Marked resolved, but the description indicates outstanding work.')
    fact.closed = false
    fact.priority = 'pending'
  }

  function topic(key: string, title: string, action: string, priority: Priority = 'pending') {
    fact.title = title
    if (key === 'passport') fact.key = key
    else if (room) fact.key = `${key}:${room}`
    if (!fact.closed || priority === 'fyi') {
      fact.priority = priority
      fact.action = action
    }
  }

  if (type === 'guest_message') {
    fact.title = 'Guest message'
    fact.detail = 'Guest-supplied text. See the original message.'
    if (!fact.closed) fact.action = 'Review the message with the desk.'
  } else if (type === 'check_in') {
    topic('stay', 'Check-in', 'Confirm the check-in status.')
  } else if (type === 'check_in_issue' || /booking name|name mismatch/i.test(text)) {
    topic(
      'identity',
      'Booking verification',
      /\bOTA\b/i.test(text) ? 'Confirm the booking name with the OTA.' : 'Verify the booking details.',
    )
    if (/booking name.+(?:did not match|mismatch).+passport/i.test(text)) {
      fact.detail =
        'The booking name did not match the passport.' +
        (/(?:^|[,.] )allowed entry[.,]/i.test(text) ? ' Entry was allowed.' : '')
      if (!fact.closed) flags.push('Name mismatch.')
    }
  } else if (type === 'no_show' || /\bno[- ]show\b/i.test(text)) {
    const disputed = /\bdisput(?:e|es|ed|ing)\b/i.test(text)
    topic(
      'noshow',
      disputed ? 'Disputed no-show charge' : 'No-show charge',
      disputed
        ? 'Investigate the dispute before confirming or reversing any charge.'
        : 'Check the booking terms and payment record before deciding.',
      disputed ? 'act' : 'pending',
    )
    if (disputed && /could not verify|unverified/i.test(text)) {
      flags.push('Dispute unverified.')
      const call = text.match(/phoned to cancel at (\d{1,2}:\d\d)/i)
      if (call)
        fact.detail = `Guest disputes the charge and reports a cancellation call at ${call[1]}. The call was not verified.`
    }
  } else if (type === 'damage_report' || /damage (?:fee|charge)/i.test(text)) {
    const proposed =
      /propos|suggest|request/i.test(text) && text.match(/\b[A-Z]{3} [\d,]+(?:\.\d\d)?(?= damage)/)?.[0]
    topic(
      'damage',
      proposed ? 'Proposed ' + proposed + ' damage fee' : 'Damage report',
      'Hold any charge pending evidence and manager approval.',
      'act',
    )
    if (/no photos?|without photos?/i.test(text)) flags.push('No photos recorded.')
    if (/no (?:manager )?approval|without (?:manager )?approval|not approved/i.test(text))
      flags.push('Approval missing.')
  } else if (type === 'early_checkout_request' || refundRequest.test(text)) {
    if (!refundRequest.test(text)) topic('checkout', 'Checkout request', 'Verify the checkout record.', 'act')
    else if (/invoice/i.test(text))
      topic('checkout', 'Refund and invoice', 'Check whether the refund and invoice were issued.', 'act')
    else topic('checkout', 'Deposit refund', 'Verify the refund status.', 'act')
    fact.detail = `Logged ${day} — ${text}`
  } else if (waiver === 'verify') {
    fact.closed = false
    flags.push('Deposit waiver unconfirmed.')
    topic('deposit', 'Verify deposit terms', 'Confirm the rate conditions before any payment.')
  } else if (waiver === 'confirmed') {
    topic('deposit', 'Deposit waived', 'Do not collect the waived deposit.', 'fyi')
    fact.detail = `${/prepaid in full/i.test(text) ? 'Prepaid in full. ' : ''}Deposit not required.`
  } else if (type === 'deposit_issue' || (type === 'finance_note' && depositMention.test(text))) {
    if (fact.closed && (depositOutcome(text) === 'verify' || proposedWork(text))) {
      fact.closed = false
      flags.push('Marked resolved, but the payment needs verification.')
    }
    const finance = /finance before check[- ]?out/i.test(text)
    const amount = text.match(/\b([A-Z]{3} [\d,.]+) deposit\b/)?.[1]
    topic(
      'deposit',
      amount ? amount + ' deposit' : 'Deposit',
      finance ? 'Flag to finance before checkout.' : 'Check deposit collection with the desk.',
      'act',
    )
    if (/no deposit collected|deposit was never collected/i.test(text)) {
      fact.detail = `Deposit${amount ? ' of ' + amount : ''} not collected.${/card declined/i.test(text) ? ' Card declined.' : ''}`
    }
  } else if (type === 'compliance' && (/passport|immigration/i.test(text) || passportReport(text))) {
    topic('passport', 'Passport reporting', 'Verify and complete outstanding scans and submissions.', 'act')
  } else if (equipment && fact.closed && roomContext(text, room).multiple) {
    fact.closed = false
    fact.priority = 'pending'
    flags.push('The room numbers disagree. Check the repair location before closing.')
    fact.action = 'Confirm which room was repaired with maintenance.'
  } else if (equipment === 'multiple') {
    fact.closed = false
    fact.priority = 'act'
    flags.push('Multiple issues in one record. Check each outcome separately.')
    fact.action = 'Verify each issue with the desk before closing.'
  } else if (equipment === 'ac') {
    const unavailable = /(?:remains|marked) out of order/i.test(text)
    topic(
      'ac',
      unavailable ? 'Air conditioning · Out of order' : 'Air conditioning',
      unavailable
        ? 'Keep out of service until maintenance confirms the repair.'
        : 'Confirm repair and room availability with maintenance.',
      'act',
    )
  } else if (equipment === 'leak') {
    const near = text.match(/\bnear (?:room )?(\d+[a-z]?)\b/i)?.[1]
    topic(
      'leak',
      near ? `Leak near room ${near}` : 'Water leak',
      'Check the area and follow up with maintenance.',
      'act',
    )
    if (near) fact.key = `leak:${near}`
  } else if (equipment === 'wifi') {
    topic('wifi', 'Wi-Fi', 'Check whether service was restored.')
  } else if (equipment === 'safe') {
    topic('safe', 'Room safe', 'Confirm access with the guest and maintenance.', 'act')
  } else if (type === 'complaint') {
    fact.title = /breakfast/i.test(text) ? 'Breakfast complaint' : 'Guest complaint'
    if (!fact.closed) fact.action = 'Verify the complaint and follow up with the guest.'
    if (!room && !event.guest) flags.push('Guest and room unknown.')
    const opening = text.match(/promised (\d{1,2}(?::\d\d)?\s*[ap]m) opening/i)
    if (opening && /breakfast/i.test(text) && /kitchen not open/i.test(text)) {
      fact.detail = `Guest reported a promised ${opening[1]} opening and a closed kitchen.`
      if (!fact.closed) fact.action = 'Verify breakfast hours and identify the guest for follow-up.'
    }
  } else if (type === 'incident' && /for awareness/i.test(text)) {
    if (/unwell|ambulance|medication/i.test(text)) fact.title = 'Guest welfare'
    fact.priority = 'fyi'
  } else if (type === 'note' && /\bparcel\b/i.test(text)) {
    fact.title = 'Parcel'
    if (!fact.closed) fact.action = 'Confirm collection status.'
  } else if (!fact.closed) fact.action = 'Verify the latest status with the desk.'

  const dateHint = text.match(relativeDay)?.[0].replace(/^tomorrow$/i, 'Tomorrow')
  if (dateHint && departure.test(text)) {
    flags.push(
      `Departure date unclear. “${dateHint}” was logged on ${day} at ${time.slice(0, 5)} local time. Verify the booking.`,
    )
  }
  if (fact.detail === text && (dateHint || /\b(?:today|tonight|yesterday)\b/i.test(text)))
    fact.detail = `Logged ${day} — ${text}`
  return fact
}
