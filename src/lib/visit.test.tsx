import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialEncounter } from '../data/mockEncounter';
import { DEFAULT_INVOICE_SETTINGS } from '../data/invoice';
import { EstimateA4, ExtemporalRxA4, MemoA4, PrescriptionsA4, SummaryA4, SummaryMobile } from '../components/documents/Documents';
import { groupByTimeOfDay, rxDrugs, testsToDo } from './documents';
import { draftFromVisit } from './invoiceDraft';
import { normalizePhone, phoneText } from './phone';

const doctors = DEFAULT_INVOICE_SETTINGS.doctors;
const withDoctor = () => ({ ...createInitialEncounter(), doctor: { id: doctors[1].id, name: doctors[1].name, title: doctors[1].title } });
const html = (s = withDoctor()) => {
  const p = { state: s, verifyBase: 'https://test.local' };
  return renderToStaticMarkup(<><SummaryA4 {...p} photos={[]} /><SummaryMobile {...p} /><PrescriptionsA4 {...p} /><ExtemporalRxA4 {...p} /><MemoA4 {...p} /><EstimateA4 {...p} /></>);
};

describe('телефон', () => {
  it('приводит разные записи к одному номеру', () => {
    for (const x of ['90 123 45 67', '998901234567', '+998 (90) 123-45-67', '+998901234567']) expect(normalizePhone(x)).toBe('+998901234567');
    expect(normalizePhone('+998')).toBe('');
    expect(normalizePhone('')).toBe('');
    expect(normalizePhone('+7 916 123-45-67')).toBe('+79161234567');
    expect(phoneText('+998901234567')).toBe('+998 90 123 45 67');
    expect(phoneText('+79161234567')).toBe('+79161234567');
  });
});

describe('документы пациента', () => {
  it('в документах врач из карты приёма, без вымышленных данных', () => {
    const h = html();
    expect(h).toContain(`${doctors[1].name}, ${doctors[1].title}`);
    for (const x of ['Соколова', 'УКЭП', 'clinic.example', '107-1', '60 дней', '45 АТ', '45 ЭП', 'Стационарная', 'стационарная']) expect(h).not.toContain(x);
  });

  it('врач не выбран — строка для подписи, а не пустая запятая', () => {
    const h = html({ ...withDoctor(), doctor: null } as unknown as ReturnType<typeof withDoctor>);
    expect(h).toContain('Врач (Ф. И. О.)');
    expect(h).not.toContain('undefined');
    expect(h).not.toContain('null');
  });

  it('стадия STATIONARY печатается как ремиссия', () => {
    const s = withDoctor();
    s.soap.assessment.primaryDiagnosis.stage = 'STATIONARY';
    expect(html(s)).toContain('стадия ремиссии');
  });

  it('«сдать до визита» — анализы, а не сам контрольный приём', () => {
    const t = testsToDo(withDoctor());
    expect(t.length).toBeGreaterThan(0);
    expect(t.some((x) => /приём/i.test(x))).toBe(false);
  });

  it('назначения пациенту — предложениями', () => {
    const steps = Object.values(groupByTimeOfDay(withDoctor())).flat().filter((x) => x.kind === 'topical');
    expect(steps.length).toBeGreaterThan(0);
    for (const x of steps) { expect(x.detail).toMatch(/^[А-ЯЁA-Z0-9].*\.$/); expect(x.detail).not.toContain('..'); }
    for (const x of rxDrugs(withDoctor())) expect(x.sig).toMatch(/\.$/);
  });
});

describe('счёт из карты приёма', () => {
  it('консультация врача, услуги за сегодня и назначенные анализы; повторный приём — в свой день', () => {
    const s = withDoctor();
    s.soap.plan.proceduresAndLabs[0] = { ...s.soap.plan.proceduresAndLabs[0], serviceCode: 'B01.008.001', name: 'Консультация дерматовенеролога' };
    const d = draftFromVisit(s, doctors);
    expect(d.items[0]).toMatchObject({ kind: 'doc', price: doctors[1].price });
    expect(d.items.filter((x) => x.kind === 'doc')).toHaveLength(1);
    expect(d.items.map((x) => x.name)).toContain('АЛТ (аланинаминотрансфераза)');
    expect(d.items.some((x) => /Контрольный приём/.test(x.name))).toBe(false);
    expect(d.patient).toMatchObject({ fio: s.patient.fullName, birthDate: s.patient.birthDate });
  });

  it('врач не выбран — остаётся консультация из прайса', () => {
    const s = { ...withDoctor(), doctor: null } as unknown as ReturnType<typeof withDoctor>;
    s.soap.plan.proceduresAndLabs[0] = { ...s.soap.plan.proceduresAndLabs[0], serviceCode: 'B01.008.001', name: 'Консультация дерматовенеролога' };
    const d = draftFromVisit(s, doctors);
    expect(d.items.some((x) => x.kind === 'doc')).toBe(false);
    expect(d.items.length).toBeGreaterThan(0);
  });
});

describe('пустые поля', () => {
  it('незаполненное не печатается прочерками', () => {
    const s = withDoctor();
    Object.assign(s.soap.subjective, { complaintTags: [], itchVasScore: 0, sleepDisturbance: false });
    Object.assign(s.soap.objective, { processCourse: null, distribution: null, symmetry: null });
    const h = html(s);
    expect(h).not.toContain('Жалобы:');
    expect(h).not.toMatch(/Течение —|процесс —/);
    s.soap.objective.distribution = 'LIMITED';
    s.soap.subjective.sleepDisturbance = true;
    expect(html(s)).toContain('Процесс ограниченный.');
    expect(html(s)).toContain('Нарушение сна.');
  });
});
