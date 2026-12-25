import { PRICE_LIST, findPrice, type PriceEntry } from './priceList';

// Счёт на оплату: каталог анализов по группам, врачи клиники, данные клиники и проверка счёта.
// Модуль общий для интерфейса и сервера. Цены и названия берутся из прейскуранта (priceList.ts).

export interface InvoiceItem {
  id: string;
  kind: 'doc' | 'lab' | 'svc';
  /** Код прейскуранта; у консультаций и услуг, вписанных вручную, его нет. */
  code?: string;
  name: string;
  nameUz?: string;
  qty: number;
  /** Цена за единицу, сум. 0 — цена ещё не указана. */
  price: number;
}

export interface InvoicePatient { id?: string; fio: string; birthDate: string; sex: '' | 'F' | 'M'; phone: string; address: string }

export interface InvoiceClinic { address: string; addressUz: string; phone: string; instagram: string; site: string }

export interface InvoiceDoctor { id: string; name: string; /** Специальность или учёная степень — печатается после имени. */ title: string; titleUz: string; price: number }

/** v — версия списка врачей: по ней дополняются настройки, сохранённые до появления специальностей. */
export interface InvoiceSettings { v?: number; clinic: InvoiceClinic; doctors: InvoiceDoctor[] }

export const INVOICE_SETTINGS_VERSION = 2;

export interface InvoiceInput { date: string; patient: InvoicePatient; items: InvoiceItem[] }

export interface Invoice extends InvoiceInput {
  id: string;
  number: number;
  total: number;
  /** Данные клиники на момент выписки счёта. */
  clinic: InvoiceClinic;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettings = {
  v: INVOICE_SETTINGS_VERSION,
  clinic: {
    address: 'г. Ташкент, ул. Буюк Ипак Йули, 185',
    addressUz: 'Тошкент ш., Буюк Ипак Йўли кўчаси, 185',
    phone: '+998 77 370 15 15',
    instagram: '@dermaclinic.uz',
    site: 'www.dermaclinic.uz',
  },
  doctors: [
    { id: 'toirov', name: 'Тоиров Бобур Акбарович', title: 'доктор медицинских наук', titleUz: 'тиббиёт фанлари доктори', price: 300000 },
    { id: 'musaev', name: 'Мусаев Орзумурод', title: 'дерматолог', titleUz: 'дерматолог', price: 200000 },
    { id: 'mirzaakhmedov', name: 'Мирзаахмедов Эльёр', title: 'дерматолог', titleUz: 'дерматолог', price: 200000 },
    { id: 'aitaliev', name: 'Аиталиев Хусан', title: 'дерматолог', titleUz: 'дерматолог', price: 200000 },
    { id: 'turaev', name: 'Тураев Диёрбек', title: 'дерматолог', titleUz: 'дерматолог', price: 200000 },
    { id: 'kabilov', name: 'Кабилов Жалолиддин', title: 'трихолог-дерматолог', titleUz: 'трихолог-дерматолог', price: 300000 },
    { id: 'samadova', name: 'Самадова Ясмина', title: 'косметолог, эстетист', titleUz: 'косметолог, эстетист', price: 200000 },
  ],
};

/** Настройки, сохранённые в первой версии раздела: добавляет специальности и нового врача, цены клиники не трогает. */
export function upgradeSettings(s: InvoiceSettings): InvoiceSettings {
  if ((s.v ?? 1) >= INVOICE_SETTINGS_VERSION) return s;
  const defaults = DEFAULT_INVOICE_SETTINGS.doctors;
  const doctors = s.doctors.map((d) => {
    const def = defaults.find((x) => x.id === d.id);
    return { ...d, name: d.name.replace(/\s*\(к\.?\s*м\.?\s*н\.?\)/i, ''), title: d.title || def?.title || '', titleUz: d.titleUz || def?.titleUz || '' };
  });
  const added = defaults.filter((x) => x.id === 'samadova' && !doctors.some((d) => d.id === x.id || d.name.startsWith('Самадова')));
  return { ...s, v: INVOICE_SETTINGS_VERSION, doctors: [...doctors, ...added] };
}

export interface LabGroup { title: string; titleUz: string; codes: string[] }

const dc = (...n: number[]) => n.map((x) => `DC-${String(x).padStart(3, '0')}`);

export const LAB_GROUPS: LabGroup[] = [
  { title: 'Общие анализы', titleUz: 'Умумий таҳлиллар', codes: ['B03.016.003', ...dc(168, 167, 169)] },
  { title: 'Биохимия крови', titleUz: 'Қон биокимёси', codes: dc(93, 94, 95, 98, 99, 100, 101, 148, 149, 140, 141, 142, 143, 144, 145, 146, 150) },
  { title: 'Липидный обмен', titleUz: 'Липид алмашинуви', codes: dc(151, 152, 153, 154, 155, 156) },
  { title: 'Углеводный обмен', titleUz: 'Углевод алмашинуви', codes: dc(91, 157, 158, 147) },
  { title: 'Железо и витамины', titleUz: 'Темир ва витаминлар', codes: ['A09.05.205', ...dc(123, 124), 'A09.05.076', ...dc(125, 126)] },
  { title: 'Микроэлементы', titleUz: 'Микроэлементлар', codes: dc(163, 162, 164, 165, 166) },
  { title: 'Щитовидная железа', titleUz: 'Қалқонсимон без', codes: ['A09.05.065', ...dc(87, 88, 89, 90)] },
  { title: 'Половые гормоны, кортизол', titleUz: 'Жинсий гормонлар, кортизол', codes: dc(83, 84, 85, 82, 102, 103, 92) },
  { title: 'Аллергия', titleUz: 'Аллергия', codes: dc(174, 175, 176) },
  { title: 'Воспаление и ревмопробы', titleUz: 'Яллиғланиш ва ревмосинамалар', codes: dc(161, 159, 160, 104, 105) },
  { title: 'Инфекции', titleUz: 'Инфекциялар', codes: dc(79, 132, 78, 135, 173, 133, 134) },
  { title: 'Гепатиты', titleUz: 'Гепатитлар', codes: dc(137, 138, 136, 139, 170, 171, 172) },
  { title: 'TORCH и урогенитальные', titleUz: 'TORCH ва урогенитал', codes: dc(110, 111, 112, 115, 117, 113, 114, 116, 120, 121, 118, 119) },
  { title: 'Онкомаркеры', titleUz: 'Онкомаркерлар', codes: dc(109, 127, 128, 129, 130, 131) },
  { title: 'Аутоиммунные', titleUz: 'Аутоиммун', codes: dc(106, 107, 108) },
];

/** В прейскуранте одна цена на три показателя билирубина — в счёте это одна строка. */
const NAME_OVERRIDE: Record<string, { name: string; nameUz: string }> = {
  'DC-095': { name: 'Билирубин общий, прямой, непрямой', nameUz: 'Билирубин: умумий, тўғри, билвосита' },
};
const HIDDEN = new Set(['DC-096', 'DC-097']);

export const invName = (p: PriceEntry) => NAME_OVERRIDE[p.code] ?? { name: p.name, nameUz: p.nameUz ?? p.name };
export const isLab = (p: PriceEntry) => p.group === 'Лабораторные анализы';
/** Цена, которую можно подставить в счёт. Диапазон и цена в долларах — 0: сумму вписывают вручную. */
export const invPrice = (p: PriceEntry) => (p.priceMax ? 0 : p.price);

let seq = 0;
const itemId = () => `it${Date.now().toString(36)}${(seq += 1).toString(36)}`;

export function itemFromPrice(p: PriceEntry): InvoiceItem {
  return { id: itemId(), kind: isLab(p) ? 'lab' : 'svc', code: p.code, ...invName(p), qty: 1, price: invPrice(p) };
}
const withTitle = (name: string, title: string) => (title ? `${name}, ${title}` : name);
export const itemFromDoctor = (d: InvoiceDoctor): InvoiceItem => ({
  id: `doc:${d.id}`, kind: 'doc', name: `Консультация: ${withTitle(d.name, d.title)}`, nameUz: `Консультация: ${withTitle(d.name, d.titleUz || d.title)}`, qty: 1, price: d.price,
});
export const itemCustom = (name: string): InvoiceItem => ({ id: itemId(), kind: 'svc', name, nameUz: name, qty: 1, price: 0 });

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-яўқғҳ0-9]+/g, ' ').trim();
// справочник прайса может обновиться с сервера — строка поиска собирается при запросе (≈190 позиций)
const haystack = () => PRICE_LIST.filter((p) => !HIDDEN.has(p.code)).map((p) => {
  const n = invName(p);
  return { p, text: norm(`${n.name} ${n.nameUz} ${p.name} ${p.group ?? ''}`) };
});

/** Поиск по всему прейскуранту: каждое слово запроса должно встретиться в названии (рус. или узб.). Анализы — первыми. */
export function searchServices(q: string, limit = 40): PriceEntry[] {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  const starts = (t: string) => (t.startsWith(words[0]) ? 0 : ` ${t}`.includes(` ${words[0]}`) ? 1 : 2);
  return haystack().filter((h) => words.every((w) => h.text.includes(w)))
    .sort((a, b) => Number(isLab(b.p)) - Number(isLab(a.p)) || starts(a.text) - starts(b.text))
    .slice(0, limit)
    .map((h) => h.p);
}

/** Порядок строк в счёте: консультации, анализы, остальные услуги; внутри — в порядке выбора. */
const ORDER = { doc: 0, lab: 1, svc: 2 } as const;
export const sortItems = (items: InvoiceItem[]) =>
  items.map((it, i) => ({ it, i })).sort((a, b) => ORDER[a.it.kind] - ORDER[b.it.kind] || a.i - b.i).map((x) => x.it);

export const invoiceTotal = (items: Pick<InvoiceItem, 'qty' | 'price'>[]) => items.reduce((s, it) => s + it.qty * it.price, 0);
export const invoiceNo = (n: number) => String(n).padStart(5, '0');

// ---------- проверка данных на сервере ----------
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
const sum = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(Math.max(n, 0), 1_000_000_000) : 0; };
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function cleanClinic(v: unknown): InvoiceClinic {
  const o = obj(v);
  return { address: str(o.address), addressUz: str(o.addressUz), phone: str(o.phone, 60), instagram: str(o.instagram, 80), site: str(o.site, 80) };
}

export function cleanSettings(v: unknown): InvoiceSettings {
  const o = obj(v);
  const seen = new Set<string>();
  const doctors = (Array.isArray(o.doctors) ? o.doctors : []).slice(0, 40).map((x, i) => {
    const d = obj(x);
    let id = str(d.id, 40).replace(/[^\w-]/g, '') || `d${i + 1}`;
    while (seen.has(id)) id = `${id}x`;
    seen.add(id);
    return { id, name: str(d.name, 120), title: str(d.title, 80), titleUz: str(d.titleUz, 80), price: sum(d.price) };
  }).filter((d) => d.name);
  return { v: INVOICE_SETTINGS_VERSION, clinic: cleanClinic(o.clinic), doctors };
}

/** Приводит счёт от клиента к допустимому виду. Возвращает текст ошибки, если счёт выписать нельзя. */
export function cleanInvoice(v: unknown): InvoiceInput | string {
  const o = obj(v);
  const p = obj(o.patient);
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 200).map((x, i): InvoiceItem => {
    const it = obj(x);
    const code = str(it.code, 40);
    const name = str(it.name);
    return {
      id: str(it.id, 60) || `i${i + 1}`,
      kind: it.kind === 'doc' || it.kind === 'lab' ? it.kind : 'svc',
      ...(code && findPrice(code) ? { code } : {}),
      name, nameUz: str(it.nameUz) || name,
      qty: Math.min(Math.max(Math.round(Number(it.qty)) || 1, 1), 999),
      price: sum(it.price),
    };
  }).filter((it) => it.name);
  if (!items.length) return 'В счёте нет ни одной услуги';
  const noPrice = items.find((it) => !it.price);
  if (noPrice) return `Не указана цена: ${noPrice.name}`;
  const date = str(o.date, 10);
  if (!isDate(date)) return 'Дата счёта в формате ГГГГ-ММ-ДД';
  const birthDate = str(p.birthDate, 10);
  return {
    date,
    patient: {
      ...(str(p.id, 60) ? { id: str(p.id, 60) } : {}),
      fio: str(p.fio), birthDate: isDate(birthDate) ? birthDate : '', sex: p.sex === 'F' || p.sex === 'M' ? p.sex : '',
      phone: str(p.phone, 60), address: str(p.address, 300),
    },
    items: sortItems(items),
  };
}

// ---------- разбивка на листы A4 ----------
/** До 24 строк — обычный лист, до 30 — уплотнённый, больше — несколько листов с нумерацией. */
export const ONE_PAGE = 24;
export const ONE_PAGE_DENSE = 30;
export function invoicePages(items: InvoiceItem[]): { pages: InvoiceItem[][]; dense: boolean } {
  if (items.length <= ONE_PAGE_DENSE) return { pages: [items], dense: items.length > ONE_PAGE };
  const pages: InvoiceItem[][] = [];
  for (let i = 0; i < items.length; i += ONE_PAGE_DENSE) pages.push(items.slice(i, i + ONE_PAGE_DENSE));
  return { pages, dense: true };
}
