// The ways a customer can send money by hand. The owner manages them in the admin page.
import { HttpError } from './lib.js';

export const ACTIONS = ['send', 'payment', 'cashout', 'bank'];
const MAX_METHODS = 10;

const method = (id, name, color, extra = {}) => ({
  id, name, number: '', action: 'send', color, enabled: false, instructions: '', instructionsEn: '', qr: '', ...extra
});

// What a shop has before the owner saves a list: bKash as it was set, Nagad and Rocket ready to fill in.
const usual = (payment) => [
  method('bkash', 'bKash', '#e2136e', { number: payment.bkash, enabled: payment.bkashEnabled }),
  method('nagad', 'Nagad', '#d9531e'),
  method('rocket', 'Rocket', '#8c3494')
];

// Fills in the list. bkash and bkashEnabled follow it, so an older version of the shop still works.
export function withMethods(payment) {
  const methods = payment.methods?.length ? payment.methods.map((m) => ({ ...method(m.id, m.name, '#e2136e'), ...m })) : usual(payment);
  const bkash = methods.find((m) => m.id === 'bkash');
  return {
    ...payment,
    methods,
    bkash: bkash?.number || payment.bkash,
    bkashEnabled: Boolean(bkash?.enabled)
  };
}

const validNumber = (m) =>
  m.action === 'bank' ? /^[\d -]{5,30}$/.test(m.number) : /^01[3-9]\d{8,9}$/.test(m.number);

// The settings to save: the change on top of what is saved, checked as a whole.
export function mergePayment(current, change) {
  const next = { ...current, ...change };
  // The bKash number and switch can still be changed on their own.
  if (!change.methods) {
    next.methods = current.methods.map((m) =>
      m.id !== 'bkash' ? m : {
        ...m,
        number: change.bkash ?? m.number,
        enabled: change.bkashEnabled ?? m.enabled
      });
  }
  if (next.methods.length > MAX_METHODS) throw new HttpError(400, `সর্বোচ্চ ${MAX_METHODS}টি পেমেন্ট মেথড রাখা যাবে।`);
  const seen = new Set();
  for (const m of next.methods) {
    if (!/^[a-z0-9]{2,20}$/.test(m.id || '') || m.id === 'wallet' || seen.has(m.id)) {
      throw new HttpError(400, 'পেমেন্ট মেথডের আইডি সঠিক নয়।');
    }
    seen.add(m.id);
    m.name = String(m.name || '').trim();
    m.number = String(m.number || '').trim();
    if (!m.name || m.name.toLowerCase() === 'wallet') throw new HttpError(400, 'পেমেন্ট মেথডের সঠিক নাম দিন।');
    if (m.number && !validNumber(m)) throw new HttpError(400, `${m.name}: সঠিক নম্বর দিন।`);
    if (m.enabled && !m.number) throw new HttpError(400, `${m.name}: চালু করার আগে নম্বর দিন।`);
  }
  return withMethods(next);
}

// A wrong number sends customers' money to a stranger, so every new number is typed twice.
// confirm is {methodId: number}, or just the number when only bKash changed.
export function checkConfirmed(current, next, confirm) {
  for (const m of next.methods) {
    const before = current.methods.find((x) => x.id === m.id);
    if (!m.number || m.number === before?.number) continue;
    const typed = typeof confirm === 'string' && m.id === 'bkash' ? confirm : confirm?.[m.id];
    if (typed !== m.number) throw new HttpError(400, `নতুন ${m.name} নম্বরটি আবার লিখে নিশ্চিত করুন।`);
  }
}

// The method a customer chose. 'bKash' is what older copies of the shop page send.
export function findMethod(payment, value) {
  const id = value === 'bKash' || value === undefined ? 'bkash' : String(value);
  const found = payment.methods.find((m) => m.id === id);
  if (!found) throw new HttpError(400, 'সঠিক পেমেন্ট মেথড দিন।');
  if (!found.enabled || !found.number) throw new HttpError(503, 'এই পেমেন্ট পদ্ধতি এখন বন্ধ আছে।');
  return found;
}

// What the shop page may know: only the methods that are switched on.
export const publicPayment = (payment) => ({ ...payment, methods: payment.methods.filter((m) => m.enabled && m.number) });
