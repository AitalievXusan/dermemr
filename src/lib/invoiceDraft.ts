import { createStore } from './store';
import { findPrice } from '../data/priceList';
import { isLab, itemFromDoctor, itemFromPrice, type InvoiceDoctor, type InvoiceItem, type InvoicePatient } from '../data/invoice';
import type { EncounterState } from '../types';

// Черновик счёта на оплату. Живёт вне страницы: можно уйти в другой раздел и вернуться к выбору,
// а из карты приёма счёт заполняется назначенными анализами одним нажатием.

export interface InvoiceDraft { id: string | null; number: number | null; date: string; patient: InvoicePatient; items: InvoiceItem[] }

export const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const emptyDraft = (): InvoiceDraft => ({ id: null, number: null, date: localToday(), patient: { fio: '', birthDate: '', sex: '', phone: '', address: '' }, items: [] });

export const draft = createStore<InvoiceDraft>(emptyDraft());
export const resetDraft = (d: InvoiceDraft = emptyDraft()) => draft.set((s) => { Object.assign(s, d); });

/** Первичная консультация в прайсе: в счёте её заменяет строка врача с его ценой. */
const CONSULT = new Set(['B01.008.001', 'DC-002', 'DC-003']);

/**
 * Счёт по визиту: консультация врача, услуги за сегодня и назначенные анализы.
 * Повторные приёмы и процедуры «на будущее» не попадают — их оплачивают в свой день.
 */
export function draftFromVisit(s: EncounterState, doctors: InvoiceDoctor[]): InvoiceDraft {
  const p = s.patient;
  const doctor = doctors.find((d) => d.id === s.doctor?.id);
  const items: InvoiceItem[] = [];
  for (const it of s.soap.plan.proceduresAndLabs) {
    const price = findPrice(it.serviceCode);
    const lab = !!price && isLab(price);
    if (it.category !== 'RENDERED' && !lab) continue;
    if (CONSULT.has(it.serviceCode) && doctor) { if (!items.some((x) => x.kind === 'doc')) items.push(itemFromDoctor(doctor)); continue; }
    // цена-диапазон в прайсе: нижнюю границу врач подтверждает в счёте сам
    const unsure = !!price?.priceMax && it.unitPrice === price.price;
    if (price) items.push({ ...itemFromPrice(price), qty: it.quantity || 1, price: unsure ? 0 : it.unitPrice });
    else items.push({ id: it.id, kind: 'svc', name: it.name, nameUz: it.name, qty: it.quantity || 1, price: it.unitPrice });
  }
  return { ...emptyDraft(), patient: { id: p.id, fio: p.fullName, birthDate: p.birthDate, sex: p.sex, phone: p.phone, address: p.address ?? '' }, items };
}
