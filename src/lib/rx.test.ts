import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { NOSOLOGIES } from '../data/nosologies';
import type { NosStage } from '../data/dayHospital';
import { cleanRx, cleanRxTemplate, ownLines, rxBrief, rxText, rxWarnings, type RxLine, type RxSheet } from '../data/rx';
import { edited, editedName, expandHow, expandTerm, hasChip, HOW_SYS, HOW_TOP, parseTyped, TERMS, toggleChip, translate } from '../data/rxText';
import { clinicCatalog, clinicSet, dxFromIcd, inStandard, innOf, QUICK_DX, searchNosologies, searchRx, setKeyFor, standardLine } from '../data/rxSets';
import { ALL_NOTES, notesFor, notesForDrugs } from '../data/rxNotes';
import { matchGuidelines, type Guideline } from './guidelines';
import { createInitialEncounter } from '../data/mockEncounter';
import { addMonths, emptyRx, mergeInto, resetRx, rx, rxFromVisit } from './rxDraft';
import { ageAt, rxHints } from './rxHints';

const today = '2026-12-28';
const guides = JSON.parse(readFileSync('src/data/guidelines.json', 'utf8')) as Guideline[];
const every = () => {
  const out: { key: string; line: RxLine }[] = [];
  for (const age of [null, 5, 9, 15, 30, 40]) for (const n of NOSOLOGIES) {
    if (n.key === 'empty') continue;
    for (const icd of n.forms ? n.forms.map((f) => f.icd![0]) : [n.icd[0]]) for (const stage of (n.stages ?? ['prog', 'stat']) as NosStage[]) for (const sex of ['F', 'M'] as const) {
      for (const line of clinicSet(n.key, { age, sex, icd, stage, today })) out.push({ key: n.key, line });
    }
  }
  return out;
};
/** Числа назначения: «1 раз в 7:30» и «соат 7:30 да» — одно и то же. */
const digits = (s: string) => (s.replace(/(^|\s)1 раз(?=\s|$)|кунига 1 маҳал/g, ' ').match(/\d+(?:[.,:]\d+)?|½/g) ?? []).sort().join(' ');

describe('лист назначений: наборы клиники', () => {
  it('каждая строка разобрана: препарат, способ и срок на двух языках, числа совпадают', () => {
    const all = every();
    expect(all.length).toBeGreaterThan(500);
    for (const { key, line } of all) {
      const id = `${key}: ${JSON.stringify(line)}`;
      expect(line.name.ru, id).toBeTruthy();
      expect(line.how.ru, id).toBeTruthy();
      expect(line.how.uz, id).toBeTruthy(); // способ применения всегда есть на узбекском
      expect(line.name.ru, id).not.toMatch(/раз |таб\.|капс\. \d|дней|месяц/);
      expect(digits(line.how.ru), id).toBe(digits(line.how.uz!));
      expect(digits(line.term.ru), id).toBe(digits(rxText(line.term, 'uz')));
      expect(digits(line.name.ru), id).toBe(digits(rxText(line.name, 'uz')));
      expect(`${line.name.ru} ${line.how.ru} ${line.term.ru}`, id).not.toMatch(/в\/м|в\/в|п\/к|ещё|до конца/); // уколы и капельницы делают в клинике
      expect(line.term.ru, id).not.toMatch(/^№/);
    }
  });

  it('один препарат в наборе один раз, срок — из рекомендаций после курса', () => {
    for (const n of NOSOLOGIES) {
      const keys = clinicSet(n.key, { age: 30, sex: 'F', icd: n.icd[0] ?? '', today }).map((l) => l.key);
      expect(new Set(keys).size, n.key).toBe(keys.length);
    }
    const acne = clinicSet('acne', { age: 20, sex: 'F', icd: 'L70.0', today });
    expect(acne.map((l) => `${l.name.ru} | ${l.how.ru} | ${l.term.ru}`)).toEqual([
      'Витамин D 5000 МЕ | 1 таб. в 8:00 | 1 месяц', 'Азитромицин 500 мг | 1 таб. в 9:00 | 6 дней', 'Изона 10 мг | 1 капс. 1 раз в день | 1 месяц',
      'Цинк | 1 таб. в 9:00 | 1 месяц', 'Бета хелп | 1 капс. 2 раза в день (8:00, 20:00) | 1 месяц', 'Бифолак актив | 1 саше 1 раз в день за 20 мин до еды | 10 дней',
      'Клензит гель (адапален) | 1 раз вечером | 1 месяц',
    ]);
    const urtic = clinicSet('urtic', { age: 30, sex: 'M', icd: 'L50.0', today });
    expect(urtic.find((l) => l.name.ru.startsWith('Лесетрин'))!.term).toEqual({ ru: '30 дней', uz: '30 кун' }); // 10 дней курса и ещё 20
    const liquid = clinicSet('follic', { age: 30, sex: 'M', icd: 'L73.8', today }).find((l) => /Кастеллани/.test(l.name.ru))!;
    expect(liquid.how).toEqual({ ru: 'наружно, 3 раза в день', uz: 'сиртга, кунига 3 маҳал' });
  });

  it('возраст, стадия и пол меняют набор', () => {
    const names = (l: RxLine[]) => l.map((x) => x.name.ru).join('; ');
    expect(names(clinicSet('vit', { age: 8, sex: 'M', icd: 'L80', stage: 'stat', today }))).toMatch(/Витамин D 2000 МЕ.*Такропик мазь 0,03%/);
    expect(names(clinicSet('vit', { age: 8, sex: 'M', icd: 'L80', today }))).not.toMatch(/EPTA|Эль-форс|Гинкго/);
    expect(names(clinicSet('psor', { age: 30, sex: 'M', icd: 'L40.0', stage: 'prog', today }))).toMatch(/Дермовейт/);
    expect(names(clinicSet('psor', { age: 30, sex: 'M', icd: 'L40.0', stage: 'stat', today }))).toMatch(/Комфодерм/);
    expect(names(clinicSet('alopecia', { age: 30, sex: 'F', icd: 'L64', today }))).toMatch(/Миноксидил 2%/);
    expect(names(clinicSet('alopecia', { age: 30, sex: 'M', icd: 'L64', today }))).toMatch(/Миноксидил 5%/);
    expect(clinicSet('empty', { age: 30, sex: 'M', icd: '', today })).toEqual([]);
  });
});

describe('перевод назначений', () => {
  it('понимает все строки клиники в обе стороны и не теряет числа', () => {
    for (const { line } of every()) for (const t of [line.how, line.term]) {
      if (!t.ru) continue;
      const uz = translate(t.ru, 'uz');
      const ru = translate(rxText(t, 'uz'), 'ru');
      expect(uz, t.ru).not.toBeNull();
      expect(ru, t.uz).not.toBeNull();
      expect(digits(uz!), t.ru).toBe(digits(t.ru));
      expect(digits(ru!), t.uz).toBe(digits(t.ru));
    }
  });

  it('типовые фразы', () => {
    expect(translate('1 таб. 2 раза в день после еды', 'uz')).toBe('1 таб. кунига 2 маҳал овқатдан кейин');
    expect(translate('1 раз вечером тонким слоем на очаги', 'uz')).toBe('кечқурун кунига 1 маҳал юпқа қатлам билан ўчоқларга');
    expect(translate('1–3 месяца', 'uz')).toBe('1–3 ой');
    expect(translate('кунига 5 маҳал овқатдан олдин', 'ru')).toBe('5 раз в день до еды');
    expect(translate('21 кун', 'ru')).toBe('21 день');
    expect(translate('1,5 ой', 'ru')).toBe('1,5 месяца');
    expect(translate('12 кун', 'ru')).toBe('12 дней');
  });

  it('незнакомое слово — текст врача остаётся как есть, без половинчатого перевода', () => {
    expect(translate('1 таб. 2 раза в день, кроме воскресенья', 'uz')).toBeNull();
    expect(edited('по схеме врача', 'ru')).toEqual({ ru: 'по схеме врача' });
    expect(edited('шифокор схемаси бўйича', 'uz')).toEqual({ ru: 'шифокор схемаси бўйича' });
    expect(edited('2 раза в день', 'ru')).toEqual({ ru: '2 раза в день', uz: 'кунига 2 маҳал' });
    expect(edited('кунига 2 маҳал', 'uz')).toEqual({ ru: '2 раза в день', uz: 'кунига 2 маҳал' });
    // короткие «и», «в» внутри слов не переводятся
    expect(translate('иначе', 'uz')).toBeNull();
  });

  it('сокращения врача', () => {
    expect(expandHow('1 таб. 2 р/д после еды', 'ru')).toBe('1 таб. 2 раза в день после еды');
    expect(expandHow('3 р/нед', 'ru')).toBe('3 раза в неделю');
    expect(expandHow('1р в день', 'ru')).toBe('1 раз в день');
    expect(expandHow('2 р/д', 'uz')).toBe('кунига 2 маҳал');
    expect(expandHow('10 мг/кг в день', 'ru')).toBe('10 мг/кг в день');
    expect(['7', '10 дн', '2 нед', '1 мес', '1,5 м', 'постоянно', '3 курса'].map((x) => expandTerm(x, 'ru'))).toEqual(['7 дней', '10 дней', '2 недели', '1 месяц', '1,5 месяца', 'постоянно', '3 курса']);
    expect(expandTerm('2 ҳ', 'uz')).toBe('2 ҳафта');
    expect(expandTerm('1 ой', 'uz')).toBe('1 ой');
  });

  it('кнопки: замена внутри группы, повторное нажатие убирает, перевод есть у каждой', () => {
    const c = (ru: string) => [...HOW_SYS, ...HOW_TOP].find((x) => x.ru === ru)!;
    let t = '';
    for (const x of ['1 таб.', '2 раза в день', 'после еды']) t = toggleChip(t, c(x), 'ru');
    expect(t).toBe('1 таб. 2 раза в день после еды');
    expect(toggleChip(t, c('3 раза в день'), 'ru')).toBe('1 таб. 3 раза в день после еды');
    expect(toggleChip(t, c('до еды'), 'ru')).toBe('1 таб. 2 раза в день до еды');
    expect(toggleChip(t, c('после еды'), 'ru')).toBe('1 таб. 2 раза в день');
    expect(hasChip(t, c('2 раза в день'), 'ru')).toBe(true);
    expect(hasChip('12 раза в день', c('2 раза в день'), 'ru')).toBe(false);
    expect(toggleChip('кунига 2 маҳал', c('3 раза в день'), 'uz')).toBe('кунига 3 маҳал');
    // часы приёма уходят вместе со старой кратностью, «вечером» и «2 раза в день» не остаются рядом
    expect(toggleChip('1 таб. в 9:00', c('2 раза в день'), 'ru')).toBe('1 таб. 2 раза в день');
    expect(toggleChip('1 капс. 2 раза в день (8:00, 20:00) после еды', c('3 раза в день'), 'ru')).toBe('1 капс. 3 раза в день после еды');
    expect(toggleChip('1 раз вечером', c('2 раза в день'), 'ru')).toBe('2 раза в день');
    expect(toggleChip('1 таб. 2 раза в день после еды', c('вечером'), 'ru')).toBe('1 таб. после еды вечером');
    expect(toggleChip('1 таб. соат 9:00 да', c('утром'), 'uz')).toBe('1 таб. эрталаб');
    expect(toggleChip('кечқурун кунига 1 маҳал', c('2 раза в день'), 'uz')).toBe('кунига 2 маҳал');
    for (const x of [...HOW_SYS, ...HOW_TOP]) { expect(translate(x.ru, 'uz'), x.ru).toBe(x.uz); expect(translate(x.uz, 'ru'), x.uz).toBe(x.ru); }
    for (const x of TERMS) { expect(translate(x.ru, 'uz')).toBe(x.uz); expect(translate(x.uz!, 'ru')).toBe(x.ru); }
  });
});

describe('строка целиком, как на бумаге', () => {
  it('делится на препарат, способ и срок', () => {
    const p = (x: string, lang: 'ru' | 'uz' = 'ru') => { const r = parseTyped(x, lang); return [r.name.ru, r.how.ru, r.term.ru]; };
    expect(p('Цинк 1 таб 2 р/д 1 мес')).toEqual(['Цинк', '1 таб. 2 раза в день', '1 месяц']);
    expect(p('Адвантан крем 2 раза в день, 10 дней')).toEqual(['Адвантан крем', '2 раза в день', '10 дней']);
    expect(p('Фукорцин наружно 2 р/д 7 дн')).toEqual(['Фукорцин', 'наружно 2 раза в день', '7 дней']);
    expect(p('Цетрин 10 мг')).toEqual(['Цетрин 10 мг', '', '']);
    expect(p('Витамин D 2000 МЕ 1 капс. утром 3 месяца')).toEqual(['Витамин D 2000 МЕ', '1 капс. утром', '3 месяца']);
    expect(p('Цинк 1 таб кунига 2 маҳал 1 ой', 'uz')).toEqual(['Цинк', '1 таб. 2 раза в день', '1 месяц']);
    expect(parseTyped('Акридерм мазь 1 р/д', 'ru').name).toEqual({ ru: 'Акридерм мазь', uz: 'Акридерм малҳами' });
    expect(editedName('Тетрациклиновая мазь 3%', 'ru').uz).toBe('Тетрациклиновая малҳами 3%');
    expect(editedName('Цинк', 'ru')).toEqual({ ru: 'Цинк' });
  });
});

describe('диагноз, стандарт, поиск', () => {
  it('частые диагнозы ведут к набору и рекомендациям', () => {
    expect(QUICK_DX.map((d) => setKeyFor(d.icd))).toEqual(['vit', 'acne', 'postacne', 'alopecia', 'alopecia', 'mycosis']);
    for (const d of QUICK_DX) expect(clinicSet(setKeyFor(d.icd), { age: 30, sex: 'M', icd: d.icd, today }).length, d.icd).toBeGreaterThan(2);
    expect(searchNosologies('псор')[0]).toMatchObject({ icd: 'L40', text: { ru: 'Псориаз' } });
    expect(searchNosologies('темиратки')[0].icd).toBe('L43');
    expect(searchNosologies('алопеция').map((x) => x.icd)).toEqual(['L64', 'L63']);
  });

  it('узбекское название диагноза — по самому точному коду', () => {
    expect(dxFromIcd('L71.0', 'Периоральный дерматит').text.uz).toBe('Периорал дерматит');
    expect(dxFromIcd('L40.4', 'Псориаз каплевидный').text).toEqual({ ru: 'Псориаз каплевидный', uz: 'Томчисимон псориаз' });
    expect(dxFromIcd('L40.0', 'Псориаз обыкновенный').text.uz).toBe('Псориаз');
    expect(dxFromIcd('C44.9', 'Злокачественное новообразование кожи').text).toEqual({ ru: 'Злокачественное новообразование кожи' });
  });

  it('отметка стандарта МЗ', () => {
    const g = (icd: string) => matchGuidelines(guides, icd);
    const has = (icd: string, ru: string, top = false) => inStandard(g(icd), icd, { name: { ru }, ...(top ? { top } : {}) });
    expect(has('L40.0', 'Дермовейт (клобетазол 0,05%) крем', true)).toBe(true);
    expect(has('L50.0', 'Цетрин 10 мг')).toBe(true); // торговое название цетиризина
    expect(has('L50.0', 'Бифолак актив')).toBe(false);
    expect(has('L70', 'Цинк')).toBeNull(); // протокола по акне нет
    expect(has('L80', 'Дексаметазон 0,5 мг')).toBe(true);
    const psor = g('L40.0')[0];
    expect(inStandard([psor], 'L40.0', standardLine(psor, psor.drugs[0]))).toBe(true);
  });

  it('строка стандарта: кратность и срок, без лишнего текста', () => {
    for (const g of guides) for (const d of g.drugs) {
      if (d.g === 'procedure') continue;
      const l = standardLine(g, d);
      expect(l.name.ru, d.n).toBeTruthy();
      if (l.how.ru && l.how.ru !== 'наружно') expect(l.how.uz, `${g.id}: ${l.how.ru}`).toBeTruthy();
      expect(l.how.ru.length).toBeLessThan(60);
    }
  });

  it('поиск препарата', () => {
    const own: RxLine[] = [{ id: 'x', name: { ru: 'Цетрин 10 мг' }, how: { ru: '1 таб. вечером', uz: '1 таб. кечқурун' }, term: { ru: '10 дней', uz: '10 кун' } }];
    expect(searchRx('цетр', own, guides, today)[0].how.ru).toBe('1 таб. вечером');
    expect(searchRx('клен', own, null, today)[0].name.ru).toBe('Клензит гель (адапален)');
    expect(searchRx('адапален', [], null, today).map((l) => l.name.ru)).toContain('Адапален 0,1%');
    expect(searchRx('ц', own, guides, today)).toEqual([]);
    const names = clinicCatalog(today).map((l) => l.name.ru);
    expect(new Set(names).size).toBe(names.length);
    expect(innOf('Роаккутан 20 мг')).toEqual(['изотретиноин']);
    expect(innOf('Метилпреднизолона ацепонат 0.1%')).toEqual(['метилпреднизолон']);
  });
});

describe('рекомендации', () => {
  it('у каждой два языка и настоящая страница протокола', () => {
    const ids = ALL_NOTES.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const x of ALL_NOTES) {
      expect(x.uz && x.uz !== x.ru, x.id).toBeTruthy();
      expect(x.uz, x.id).not.toMatch(/[щы]/i); // в узбекской кириллице этих букв нет
      if (x.src) expect(guides.some((g) => g.id === x.src![0] && g.kp), x.id).toBe(true);
    }
  });
  it('подбираются по коду и по препаратам', () => {
    expect(notesFor('L71.0')[0].id).toBe('pod-zero');
    expect(notesFor('L71.8')[0].id).toBe('ros-food');
    expect(notesFor('B35.4')[0].id).toBe('mic-family');
    expect(notesFor('B35.3')[0].id).toBe('myc-shoes');
    expect(notesFor('Z00')).toEqual([]);
    expect(notesForDrugs(['Доксилан 0,1 г']).map((x) => x.id)).toEqual(['drug-doxy']);
  });
});

describe('проверка листа на сервере', () => {
  const base = { date: '2026-12-26', patient: { fio: 'Тест', birthDate: '1990-05-12', sex: 'F', phone: '', address: '' }, doctor: { id: 'aitaliev', name: 'Аиталиев Хусан', title: 'дерматолог', titleUz: 'дерматолог' }, dx: { icd: 'l70.0', text: { ru: 'Акне' } }, notes: [], next: '' };
  const line = { id: 'a', name: { ru: ' Цинк ', uz: 'Цинк' }, how: { ru: '1 таб. утром', uz: '1 таб. эрталаб' }, term: { ru: '1 месяц', uz: '1 ой' } };
  it('чистит и отклоняет', () => {
    expect(cleanRx({ ...base, lines: [] })).toContain('нет ни лекарств');
    expect(cleanRx({ ...base, lines: [line], doctor: {} })).toContain('врач');
    expect(cleanRx({ ...base, lines: [line], date: '26.12.2026' })).toContain('Дата');
    const ok = cleanRx({ ...base, lines: [line, { name: {}, how: {} }], notes: [{ text: { ru: '', uz: 'Сув ичинг' } }], next: 'завтра' });
    expect(ok).toMatchObject({ dx: { icd: 'L70.0' }, next: '', lines: [{ id: 'a', name: { ru: 'Цинк' }, how: { ru: '1 таб. утром', uz: '1 таб. эрталаб' } }], notes: [{ text: { ru: 'Сув ичинг' } }] });
    expect((ok as { lines: RxLine[] }).lines).toHaveLength(1);
    expect((ok as { lines: RxLine[] }).lines[0].name).toEqual({ ru: 'Цинк' }); // одинаковый текст второй раз не хранится
    expect(cleanRxTemplate({ name: '', lines: [line] })).toContain('название');
    expect(cleanRxTemplate({ name: 'Моё акне', dx: base.dx, lines: [line], patient: base.patient })).not.toHaveProperty('patient');
  });
  it('сноски печатаются сами', () => {
    const w = (ru: string) => rxWarnings([{ name: { ru } }], 'ru').join(' ');
    expect(w('Изона 10 мг')).toMatch(/беременности.*АЛТ/);
    expect(w('Трихопол 250 мг')).toMatch(/алкоголь/);
    expect(w('Метрогил гель')).toBe('');
    expect(w('Розамет крем')).toBe('');
    expect(w('Дексаметазон 0,5 мг')).toMatch(/дозу без назначения/);
    expect(w('Цинк')).toBe('');
  });
  it('свои препараты и краткая запись', () => {
    const l = (ru: string, key?: string): RxLine => ({ id: ru, ...(key ? { key } : {}), name: { ru }, how: { ru: 'раз' }, term: { ru: '' } });
    const own = ownLines([{ lines: [l('Старый'), l('Клиники', 'c:x')] }, { lines: [l('Новый'), l('Стандарт', 'm:x:1'), l('Старый')] }], []);
    expect(own.map((x) => x.name.ru)).toEqual(['Новый', 'Стандарт', 'Старый']);
    expect(own.every((x) => !x.key)).toBe(true);
    const s = { id: '1', number: 7, clinic: {}, createdAt: '', updatedAt: '', ...base, lines: [l('А')], doctor: base.doctor } as unknown as RxSheet;
    expect(rxBrief(s)).toMatchObject({ number: 7, fio: 'Тест', lines: 1, notes: 0, doctor: 'Аиталиев Хусан' });
  });
});

describe('лист из карты приёма и черновик', () => {
  it('план лечения переносится целиком', () => {
    const e = createInitialEncounter();
    const d = rxFromVisit(e);
    const P = e.soap.plan;
    expect(d.patient).toMatchObject({ id: e.patient.id, fio: e.patient.fullName, allergies: e.patient.allergies });
    expect(d.lines).toHaveLength(P.systemicTherapy.length + P.topicalTherapy.length + P.extemporalPrescriptions.length);
    for (const x of [...P.systemicTherapy, ...P.topicalTherapy]) expect(d.lines.some((l) => l.name.ru.startsWith(x.drugName)), x.drugName).toBe(true);
    expect(d.lines.every((l) => l.how.ru && !/undefined|,,|сутки/.test(l.how.ru))).toBe(true);
    expect(d.notes.length).toBeGreaterThan(0);
    expect(d.dx.icd).toBe(e.soap.assessment.primaryDiagnosis.icd10Code);
  });

  it('шаблон добавляется без повторов, данные пациента остаются', () => {
    resetRx({ ...emptyRx('aitaliev'), patient: { fio: 'Тест', birthDate: '', sex: '', phone: '', address: '' } });
    const l = (ru: string): RxLine => ({ id: ru, name: { ru }, how: { ru: '1 раз в день' }, term: { ru: '' } });
    const tpl = { dx: { icd: 'L70', text: { ru: 'Акне' } }, lines: [l('Цинк'), l('Селен')], notes: [{ id: 'n', text: { ru: 'Пить воду' } }] };
    expect(mergeInto(tpl)).toEqual({ lines: 2, notes: 1 });
    expect(mergeInto({ ...tpl, lines: [l('цинк '), l('Медь')] })).toEqual({ lines: 1, notes: 0 });
    expect(rx.get().lines.map((x) => x.name.ru)).toEqual(['Цинк', 'Селен', 'Медь']);
    expect(rx.get().patient.fio).toBe('Тест');
    expect(rx.get().dx.text.ru).toBe('Акне');
    expect(new Set(rx.get().lines.map((x) => x.id)).size).toBe(3);
    resetRx(emptyRx());
  });

  it('дата контрольного приёма', () => {
    expect(addMonths('2026-12-26', 7, 0)).toBe('2027-01-02');
    expect(addMonths('2026-12-26', 0, 1)).toBe('2027-01-26');
    expect(addMonths('2027-01-31', 0, 1)).toBe('2027-02-28');
    expect(addMonths('2026-12-31', 0, 2)).toBe('2027-02-28');
  });
});

describe('подсказки врачу', () => {
  const l = (ru: string, top = false): RxLine => ({ id: ru, ...(top ? { top } : {}), name: { ru }, how: { ru: '' }, term: { ru: '' } });
  const p = { fio: '', birthDate: '', sex: 'F' as const, phone: '', address: '' };
  const all = (lines: RxLine[], i: number, x = {}, age: number | null = 30) => rxHints(lines, i, { ...p, ...x }, age).map((h) => `${h.level}: ${h.ru}`).join(' | ');
  it('аллергия и беременность — по торговым названиям тоже', () => {
    expect(all([l('Доксилан 0,1 г')], 0, { allergies: ['тетрациклины'] })).toMatch(/danger: У пациента аллергия: тетрациклины/);
    expect(all([l('Амоксиклав 625')], 0, { allergies: ['Пенициллин'] })).toMatch(/danger/);
    expect(all([l('Изона 10 мг')], 0, { pregnant: true })).toMatch(/danger: Пациентка беременна/);
    expect(all([l('Цинк')], 0, { allergies: ['Пенициллин'], pregnant: true })).toBe('');
  });
  it('несовместимость и повтор вещества — один раз, у нижней строки', () => {
    const pair = [l('Изона 10 мг'), l('Доксилан 0,1 г')];
    expect(all(pair, 0)).not.toMatch(/тетрациклин/);
    expect(all(pair, 1)).toMatch(/danger: Системные ретиноиды \+ тетрациклины/);
    expect(all([l('Ламира (витамин D3 5000 МЕ)'), l('Витамин D 5000 МЕ')], 1)).toMatch(/warn: То же вещество уже есть в строке 1/);
    expect(all([l('Витамин D 5000 МЕ'), l('Витамин B комплекс')], 1)).toBe('');
  });
  it('дети и пол', () => {
    expect(all([l('Такропик мазь 0,1%', true)], 0, {}, 9)).toMatch(/0,03%/);
    expect(all([l('Такропик мазь 0,1%', true)], 0, {}, 30)).toBe('');
    expect(all([l('Азитромицин 500 мг')], 0, {}, 9)).toMatch(/массе тела/);
    expect(all([l('Миноксидил 5% раствор', true)], 0)).toMatch(/2%/);
    expect(ageAt('1994-12-27', '2026-12-26')).toBe(31);
    expect(ageAt('1994-12-26', '2026-12-26')).toBe(32);
    expect(ageAt('', '2026-12-26')).toBeNull();
  });
});
