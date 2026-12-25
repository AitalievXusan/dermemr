import { describe, expect, it } from 'vitest';
import { PRICE_LIST, findPrice } from '../data/priceList';
import {
  DEFAULT_INVOICE_SETTINGS, LAB_GROUPS, ONE_PAGE_DENSE, cleanInvoice, cleanSettings, invName, invoicePages, invoiceTotal, isLab, itemCustom, itemFromDoctor, itemFromPrice, searchServices, sortItems, upgradeSettings, type InvoiceSettings,
} from '../data/invoice';

const patient = { fio: 'Тест', birthDate: '1990-05-12', sex: 'F', phone: '', address: '' };

describe('счёт на оплату', () => {
  it('каждый анализ прейскуранта с ценой есть в группах ровно один раз', () => {
    const codes = LAB_GROUPS.flatMap((g) => g.codes);
    expect(new Set(codes).size).toBe(codes.length);
    const priced = PRICE_LIST.filter((p) => isLab(p) && p.price > 0 && !p.custom).map((p) => p.code);
    expect([...codes].sort()).toEqual([...priced].sort());
    expect(codes.length).toBe(97);
  });

  it('цены врачей по списку клиники', () => {
    expect(DEFAULT_INVOICE_SETTINGS.doctors.map((d) => d.price)).toEqual([300000, 200000, 200000, 200000, 200000, 300000, 200000]);
    expect(itemFromDoctor(DEFAULT_INVOICE_SETTINGS.doctors[0]).name).toBe('Консультация: Тоиров Бобур Акбарович, доктор медицинских наук');
    expect(itemFromDoctor(DEFAULT_INVOICE_SETTINGS.doctors[6]).name).toBe('Консультация: Самадова Ясмина, косметолог, эстетист');
  });

  it('настройки первой версии дополняются, цены и новые врачи клиники сохраняются', () => {
    const old = { clinic: DEFAULT_INVOICE_SETTINGS.clinic, doctors: [{ id: 'toirov', name: 'Тоиров Бобур Акбарович (к.м.н.)', price: 350000 }, { id: 'dx', name: 'Другой врач', price: 1 }] } as unknown as InvoiceSettings;
    const s = upgradeSettings(old);
    expect(s.doctors.map((d) => [d.name, d.title, d.price])).toEqual([
      ['Тоиров Бобур Акбарович', 'доктор медицинских наук', 350000], ['Другой врач', '', 1], ['Самадова Ясмина', 'косметолог, эстетист', 200000],
    ]);
    // убранный позже врач не возвращается
    const saved = cleanSettings({ ...s, doctors: s.doctors.slice(0, 2) });
    expect(upgradeSettings(saved).doctors).toHaveLength(2);
  });

  it('билирубин — одна строка на три показателя', () => {
    expect(invName(findPrice('DC-095')!).name).toContain('непрямой');
    expect(searchServices('билирубин').map((p) => p.code)).toEqual(['DC-095', 'B03.016.004']);
  });

  it('поиск: рус., узб., латиница, несколько слов', () => {
    expect(searchServices('ттг')[0].code).toBe('A09.05.065');
    expect(searchServices('витамин d')[0].code).toBe('A09.05.205');
    expect(searchServices('чистка лица').map((p) => p.code)).toContain('DC-009');
    expect(searchServices('буйрак')[0].code).toBe('DC-107');
    expect(searchServices('  ')).toEqual([]);
  });

  it('диапазон и цена в долларах требуют ручной суммы', () => {
    expect(itemFromPrice(findPrice('DC-009')!).price).toBe(0);
    expect(itemFromPrice(findPrice('DC-010')!).price).toBe(0);
    expect(itemFromPrice(findPrice('A09.05.065')!).price).toBe(80000);
  });

  it('порядок строк и сумма', () => {
    const doc = itemFromDoctor(DEFAULT_INVOICE_SETTINGS.doctors[0]);
    const lab = { ...itemFromPrice(findPrice('A09.05.065')!), qty: 2 };
    const svc = { ...itemCustom('Перевязка'), price: 50000 };
    expect(sortItems([svc, lab, doc]).map((x) => x.kind)).toEqual(['doc', 'lab', 'svc']);
    expect(invoiceTotal([svc, lab, doc])).toBe(510000);
  });

  it('проверка на сервере', () => {
    expect(cleanInvoice({ date: '2026-12-25', patient, items: [] })).toBe('В счёте нет ни одной услуги');
    expect(cleanInvoice({ date: '2026-12-25', patient, items: [itemCustom('Без цены')] })).toContain('Не указана цена');
    expect(cleanInvoice({ date: '25.12.2026', patient, items: [{ name: 'A', price: 1 }] })).toContain('Дата');
    const ok = cleanInvoice({ date: '2026-12-25', patient: { ...patient, sex: 'x' }, items: [{ name: ' A ', price: '100.4', qty: -3, kind: 'zzz', code: 'нет' }] });
    expect(ok).toMatchObject({ patient: { sex: '' }, items: [{ name: 'A', price: 100, qty: 1, kind: 'svc' }] });
    const s = cleanSettings({ clinic: { phone: 1 }, doctors: [{ id: 'a', name: 'A', price: 5 }, { id: 'a', name: 'B' }, { name: '' }] });
    expect(s.doctors.map((d) => d.id)).toEqual(['a', 'ax']);
  });

  it('листы A4', () => {
    const it1 = (n: number) => Array.from({ length: n }, (_, i) => itemCustom(`У${i}`));
    expect(invoicePages(it1(10))).toMatchObject({ dense: false });
    expect(invoicePages(it1(30)).pages).toHaveLength(1);
    const big = invoicePages(it1(80));
    expect(big.pages.map((p) => p.length)).toEqual([ONE_PAGE_DENSE, ONE_PAGE_DENSE, 20]);
  });
});
