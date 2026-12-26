import { createStore } from './store';
import { localToday } from './invoiceDraft';
import { daysText, editedName, edited } from '../data/rxText';
import { dxFromIcd } from '../data/rxSets';
import { RX_DRAFT, SKIN, rxId, type RxDx, type RxLine, type RxNote, type RxSheet } from '../data/rx';
import type { NosStage } from '../data/dayHospital';
import type { InvoicePatient } from '../data/invoice';
import type { EncounterState } from '../types';

// Черновик листа назначений. Живёт вне страницы: можно уйти в другой раздел и вернуться;
// при случайной перезагрузке вкладки восстанавливается.

/** Пациент из базы приносит с собой аллергии и беременность — для предупреждений, в лист они не пишутся. */
export interface RxPatient extends InvoicePatient { allergies?: string[]; pregnant?: boolean }
export interface RxDraft {
  id: string | null; number: number | null; date: string; patient: RxPatient; doctorId: string; dx: RxDx; stage?: NosStage; lines: RxLine[]; notes: RxNote[]; next: string;
}

export const emptyRx = (doctorId = ''): RxDraft => ({
  id: null, number: null, date: localToday(), patient: { fio: '', birthDate: '', sex: '', phone: '', address: '' }, doctorId, dx: { icd: '', text: { ru: '' } }, lines: [], notes: [], next: '',
});
const isBlank = (d: RxDraft) => !d.id && !d.lines.length && !d.notes.length && !d.patient.fio && !d.dx.text.ru;

function restore(): RxDraft {
  try {
    const d = JSON.parse(sessionStorage.getItem(RX_DRAFT) ?? 'null') as RxDraft | null;
    if (d && Array.isArray(d.lines) && Array.isArray(d.notes) && d.patient && !isBlank({ ...emptyRx(), ...d })) return { ...emptyRx(), ...d };
  } catch { /* повреждённый черновик не мешает работе */ }
  return emptyRx();
}

export const rx = createStore<RxDraft>(typeof sessionStorage === 'undefined' ? emptyRx() : restore());
rx.subscribe(() => {
  try { sessionStorage.setItem(RX_DRAFT, JSON.stringify(rx.get())); } catch { /* хранилище недоступно */ }
});
export const resetRx = (d: RxDraft = emptyRx(rx.get().doctorId)) => rx.replace(d);
export const rxDirty = () => !rx.get().id && !isBlank(rx.get());

/** Лист из базы — в черновик для правки (тот же номер). */
export const rxFromSheet = (s: RxSheet): RxDraft => ({
  id: s.id, number: s.number, date: s.date, patient: { ...s.patient }, doctorId: s.doctor.id, dx: { ...s.dx }, lines: s.lines.map((l) => ({ ...l })), notes: s.notes.map((n) => ({ ...n })), next: s.next,
});

/** Добавляет лекарства и рекомендации из шаблона или прошлого листа; то, что уже есть, не повторяется. */
export function mergeInto(x: { dx: RxDx; lines: RxLine[]; notes: RxNote[] }): { lines: number; notes: number } {
  const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  const added = { lines: 0, notes: 0 };
  rx.set((s) => {
    const names = new Set(s.lines.map((l) => norm(l.name.ru)));
    const texts = new Set(s.notes.map((n) => norm(n.text.ru)));
    for (const l of x.lines) if (!names.has(norm(l.name.ru))) { s.lines.push({ ...l, id: rxId() }); added.lines += 1; }
    for (const n of x.notes) if (!texts.has(norm(n.text.ru))) { s.notes.push({ ...n, id: rxId('rn') }); added.notes += 1; }
    if (!s.dx.text.ru) s.dx = { ...x.dx };
  });
  return added;
}

export const addMonths = (iso: string, days: number, months: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  // 31 января + 1 месяц — последний день февраля, а не 3 марта
  const last = new Date(y, m - 1 + months + 1, 0).getDate();
  const x = new Date(y, m - 1 + months, Math.min(d, last) + days);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

/** Лист из карты приёма: препараты плана, уход и общие рекомендации, дата повторного визита. */
export function rxFromVisit(s: EncounterState): RxDraft {
  const P = s.soap.plan;
  const a = s.soap.assessment.primaryDiagnosis;
  const join = (...x: (string | undefined)[]) => x.map((v) => (v ?? '').trim().replace(/\.$/, '')).filter(Boolean).join(', ');
  const day = (x: string) => x.replace(/в сутки/g, 'в день');
  const lower = (x: string) => (/^[А-ЯЁ][а-яё]/.test(x) ? x[0].toLowerCase() + x.slice(1) : x);
  const line = (name: string, how: string, days: number, top: boolean): RxLine => ({
    id: rxId(), ...(top ? { top: true } : {}), name: editedName(name, 'ru'), how: edited(day(how), 'ru'), term: days ? daysText(String(days)) : { ru: '' },
  });
  const lines: RxLine[] = [
    ...P.systemicTherapy.filter((x) => x.drugName).map((x) => line(x.drugName, join([x.dose, x.regimen].filter(Boolean).join(' '), x.mealRelation), x.durationDays, false)),
    ...P.topicalTherapy.filter((x) => x.drugName).map((x) => line(SKIN.test(x.drugName) || !x.form ? x.drugName : `${x.drugName}, ${x.form.toLowerCase()}`, join(x.frequency, lower(x.applicationZone), lower(x.method), x.taperingScheme && lower(x.taperingScheme)), x.durationDays, true)),
    ...P.extemporalPrescriptions.map((x) => line(x.title, join(x.applicationZone, lower(x.sig)), x.durationDays ?? 0, true)),
  ];
  const texts = [
    ...P.skincareRoutine.filter((c) => c.productRecommendation).map((c) => `${c.step}: ${c.productRecommendation}`),
    ...P.generalRecommendations.split('\n').map((x) => x.trim()).filter(Boolean),
  ];
  const p = s.patient;
  const today = localToday();
  return {
    ...emptyRx(s.doctor?.id ?? ''),
    patient: { id: p.id, fio: p.fullName, birthDate: p.birthDate, sex: p.sex, phone: p.phone, address: p.address ?? '', ...(p.allergies.length ? { allergies: p.allergies } : {}), ...(p.isPregnantOrLactating ? { pregnant: true } : {}) },
    dx: dxFromIcd(a.icd10Code, [a.icd10Name, a.clinicalForm && a.clinicalForm !== a.icd10Name ? a.clinicalForm.toLowerCase() : ''].filter(Boolean).join(', ')),
    lines, notes: texts.map((ru) => ({ id: rxId('rn'), text: { ru } })), next: P.followUpDays ? addMonths(today, P.followUpDays, 0) : '',
  };
}
