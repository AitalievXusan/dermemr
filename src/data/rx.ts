import { isDate, type InvoiceClinic, type InvoicePatient } from './invoice';
import { isIsotretinoin, WARN } from './dayHospital';
import { ALCOHOL_NOTE } from './nosologies';
import { DEX_NOTE } from './vitBuilder';

// Лист быстрых назначений: пациент, врач, диагноз, лекарства, рекомендации. Модуль общий для интерфейса и сервера.

export type RxLang = 'ru' | 'uz';
/** Текст на двух языках. uz нет — в узбекском листе печатается то же, что в русском (так врач и написал). */
export interface RxText { ru: string; uz?: string }
export const rxText = (t: RxText, lang: RxLang) => (lang === 'uz' ? t.uz || t.ru : t.ru);

/** Лекарство в листе: название, как применять, срок. */
export interface RxLine {
  id: string;
  /** Откуда строка: «c:…» — листы клиники, «m:…» — стандарт МЗ. У строк, вписанных врачом, ключа нет. */
  key?: string;
  /** Наружное средство: у жидкостей в листе пишется «наружно». */
  top?: boolean;
  name: RxText;
  how: RxText;
  term: RxText;
}
export interface RxNote { id: string; /** Ключ из списка готовых рекомендаций. */ key?: string; text: RxText }
export interface RxDoctor { id: string; name: string; title: string; titleUz: string }
export interface RxDx { /** Код МКБ-10, если диагноз выбран из списка. */ icd: string; text: RxText }

export interface RxInput {
  date: string;
  patient: InvoicePatient;
  doctor: RxDoctor;
  dx: RxDx;
  lines: RxLine[];
  notes: RxNote[];
  /** Контрольный приём, ГГГГ-ММ-ДД; пусто — не назначен. */
  next: string;
}

export interface RxSheet extends RxInput {
  id: string;
  number: number;
  /** Данные клиники на момент выписки. */
  clinic: InvoiceClinic;
  createdAt: string;
  updatedAt: string;
}

/** Строка в списке последних листов: полный лист загружается только при открытии. */
export interface RxBrief { id: string; number: number; date: string; patientId?: string; fio: string; dx: RxDx; doctor: string; lines: number; notes: number }
export const rxBrief = (s: RxSheet): RxBrief => ({
  id: s.id, number: s.number, date: s.date, ...(s.patient.id ? { patientId: s.patient.id } : {}), fio: s.patient.fio, dx: s.dx, doctor: s.doctor.name, lines: s.lines.length, notes: s.notes.length,
});

/** Свой шаблон врача: диагноз, лекарства и рекомендации без данных пациента. */
export interface RxTemplate { id: string; name: string; dx: RxDx; lines: RxLine[]; notes: RxNote[]; savedAt: string }

export interface RxHome { sheets: RxBrief[]; templates: RxTemplate[]; /** Лекарства, которые врачи вписывали сами: подсказываются при вводе. */ own: RxLine[] }

/** Черновик листа в этой вкладке браузера: переживает перезагрузку, стирается при выходе. */
export const RX_DRAFT = 'dermemr-rx';

let seq = 0;
export const rxId = (p = 'rl') => `${p}${Date.now().toString(36)}${(seq += 1).toString(36)}`;
export const rxNo = (n: number) => String(n).padStart(5, '0');

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
export const rxName = (l: Pick<RxLine, 'name'>) => norm(l.name.ru);

/** Лекарства, вписанные врачами вручную или дополненные к стандарту, — последние первыми, без повторов. */
export function ownLines(sheets: Pick<RxSheet, 'lines'>[], templates: Pick<RxTemplate, 'lines'>[], limit = 200): RxLine[] {
  const out = new Map<string, RxLine>();
  for (const s of [...sheets].reverse().concat(templates)) {
    for (const l of s.lines) {
      const k = rxName(l);
      if (l.key?.startsWith('c:') || !k || !l.how.ru || out.has(k)) continue;
      const { key: _key, ...mine } = l;
      out.set(k, mine);
      if (out.size >= limit) return [...out.values()];
    }
  }
  return [...out.values()];
}

// ---------- сноски, которые печатаются сами ----------
/** Наружные и глазные формы по названию. */
export const SKIN = /(^|[^а-яёa-z])(маз[ьи]|крем|гел[ьи]?|лосьон|эмульси|шампун|паст[аы]|пен[аы]|спрей|лак|капли|малҳам)/i;
const lowerFirst = (s: string) => s[0].toLowerCase() + s.slice(1);

/** Обязательные предупреждения под таблицей лекарств: изотретиноин, метронидазол, дексаметазон. */
export function rxWarnings(lines: Pick<RxLine, 'name'>[], lang: RxLang): string[] {
  const names = lines.map((l) => `${l.name.ru} ${l.name.uz ?? ''}`);
  const out: string[] = [];
  if (names.some(isIsotretinoin)) out.push(`Изотретиноин: ${lowerFirst(WARN[lang])}`);
  // сноски об алкоголе и о дозе — к приёму внутрь и капельницам, не к мазям и гелям
  if (names.some((n) => /трихопол|метр?огил|метронидаз/i.test(n) && !SKIN.test(n))) out.push(ALCOHOL_NOTE[lang]);
  if (names.some((n) => /дексаметазон/i.test(n) && !SKIN.test(n))) out.push(DEX_NOTE[lang]);
  return out;
}

// ---------- проверка данных на сервере ----------
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 300): RxText => {
  const o = obj(v);
  const ru = str(o.ru, max);
  const uz = str(o.uz, max);
  // хватает одного языка; одинаковый текст второй раз не хранится
  return { ru: ru || uz, ...(uz && uz !== ru && ru ? { uz } : {}) };
};
const keyOf = (v: unknown) => { const k = str(v, 120); return k ? { key: k } : {}; };

export const cleanLines = (v: unknown): RxLine[] => arr(v).slice(0, 60).map((x, i): RxLine => {
  const o = obj(x);
  return { id: str(o.id, 60) || `l${i + 1}`, ...keyOf(o.key), ...(o.top === true ? { top: true } : {}), name: text(o.name), how: text(o.how), term: text(o.term, 120) };
}).filter((l) => l.name.ru || l.how.ru);

export const cleanNotes = (v: unknown): RxNote[] => arr(v).slice(0, 60).map((x, i): RxNote => {
  const o = obj(x);
  return { id: str(o.id, 60) || `n${i + 1}`, ...keyOf(o.key), text: text(o.text, 600) };
}).filter((n) => n.text.ru);

export const cleanDx = (v: unknown): RxDx => { const o = obj(v); return { icd: str(o.icd, 12).toUpperCase(), text: text(o.text) }; };

/** Приводит лист от клиента к допустимому виду. Возвращает текст ошибки, если лист сохранить нельзя. */
export function cleanRx(v: unknown): RxInput | string {
  const o = obj(v);
  const p = obj(o.patient);
  const d = obj(o.doctor);
  const lines = cleanLines(o.lines);
  const notes = cleanNotes(o.notes);
  if (!lines.length && !notes.length) return 'В листе нет ни лекарств, ни рекомендаций';
  const doctor: RxDoctor = { id: str(d.id, 60), name: str(d.name, 120), title: str(d.title, 80), titleUz: str(d.titleUz, 80) };
  if (!doctor.name) return 'Не выбран врач';
  const date = str(o.date, 10);
  if (!isDate(date)) return 'Дата листа в формате ГГГГ-ММ-ДД';
  const birthDate = str(p.birthDate, 10);
  const next = str(o.next, 10);
  return {
    date,
    patient: {
      ...(str(p.id, 60) ? { id: str(p.id, 60) } : {}),
      fio: str(p.fio), birthDate: isDate(birthDate) ? birthDate : '', sex: p.sex === 'F' || p.sex === 'M' ? p.sex : '',
      phone: str(p.phone, 60), address: str(p.address, 300),
    },
    doctor, dx: cleanDx(o.dx), lines, notes, next: isDate(next) ? next : '',
  };
}

/** Шаблон: название обязательно, данных пациента в нём нет. */
export function cleanRxTemplate(v: unknown): Omit<RxTemplate, 'id' | 'savedAt'> | string {
  const o = obj(v);
  const name = str(o.name, 120);
  const lines = cleanLines(o.lines);
  const notes = cleanNotes(o.notes);
  if (!name) return 'Нужно название шаблона';
  if (!lines.length && !notes.length) return 'Пустой лист нельзя сохранить как шаблон';
  return { name, dx: cleanDx(o.dx), lines, notes };
}
