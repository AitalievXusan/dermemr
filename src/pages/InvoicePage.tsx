import { useEffect, useMemo, useRef, useState } from 'react';
import { deleteInvoice, fetchInvoices, fetchPatients, getInvoice, saveInvoice, saveInvoiceSettings, type PatientBrief } from '../lib/api';
import { navigate } from '../lib/router';
import { createStore, useStore } from '../lib/store';
import { dateRu } from '../lib/format';
import { getLang, money, useT } from '../lib/i18n';
import { Field, Segmented, Stepper } from '../components/ui/controls';
import { Icon } from '../components/ui/Icon';
import { noteText } from '../components/ui/Price';
import { toast } from '../state';
import { findPrice, type PriceEntry } from '../data/priceList';
import {
  DEFAULT_INVOICE_SETTINGS, LAB_GROUPS, invName, invoiceNo, invoiceTotal, itemCustom, itemFromDoctor, itemFromPrice, searchServices, sortItems,
  type Invoice, type InvoiceDoctor, type InvoiceItem, type InvoicePatient, type InvoiceSettings,
} from '../data/invoice';
import { normalizePhone, TopBar } from './QueuePage';

// Счёт на оплату: пациент → врач → анализы → печать. Справа всегда видны выбранные услуги и сумма.

interface Draft { id: string | null; number: number | null; date: string; patient: InvoicePatient; items: InvoiceItem[] }

const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const emptyDraft = (): Draft => ({ id: null, number: null, date: localToday(), patient: { fio: '', birthDate: '', sex: '', phone: '', address: '' }, items: [] });

/** Черновик переживает переход в другой раздел: можно открыть очередь и вернуться к выбору. */
const draft = createStore<Draft>(emptyDraft());
const reset = (d: Draft = emptyDraft()) => draft.set((s) => { Object.assign(s, d); });
const patch = (p: Partial<InvoicePatient>) => draft.set((s) => { s.patient = { ...s.patient, ...p }; });
const setItems = (f: (xs: InvoiceItem[]) => InvoiceItem[]) => draft.set((s) => { s.items = f(s.items); });
const patchItem = (id: string, p: Partial<InvoiceItem>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
const removeItem = (id: string) => setItems((xs) => xs.filter((x) => x.id !== id));

const togglePrice = (p: PriceEntry) => setItems((xs) => (xs.some((x) => x.code === p.code) ? xs.filter((x) => x.code !== p.code) : [...xs, itemFromPrice(p)]));
const toggleDoctor = (d: InvoiceDoctor) => setItems((xs) => (xs.some((x) => x.id === `doc:${d.id}`) ? xs.filter((x) => x.id !== `doc:${d.id}`) : [...xs, itemFromDoctor(d)]));

const local = (it: { name: string; nameUz?: string }) => (getLang() === 'uz' && it.nameUz ? it.nameUz : it.name);

/** Поле суммы: показывает «200 000», принимает любые пробелы. */
function MoneyInput({ value, onChange, label, autoFocus }: { value: number; onChange: (n: number) => void; label: string; autoFocus?: boolean }) {
  const t = useT();
  return (
    <input
      className={`input mono inv-money${value ? '' : ' is-missing'}`}
      inputMode="numeric"
      autoFocus={autoFocus}
      aria-label={label}
      placeholder={t('цена, сум')}
      value={value ? value.toLocaleString('ru-RU') : ''}
      onFocus={(e) => e.target.select()}
      onChange={(e) => onChange(Math.min(Number(e.target.value.replace(/\D/g, '')) || 0, 1_000_000_000))}
    />
  );
}

function PatientBlock({ patients }: { patients: PatientBrief[] }) {
  const t = useT();
  const p = useStore(draft, (s) => s.patient);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const q = p.fio.trim().toLowerCase();
  const found = open && q.length > 1 && !p.id
    ? patients.filter((x) => q.split(/\s+/).every((w) => x.fullName.toLowerCase().includes(w))).slice(0, 6)
    : [];
  const choose = (x: PatientBrief) => {
    patch({ id: x.id, fio: x.fullName, birthDate: x.birthDate ?? '', sex: x.sex ?? '', phone: x.phone ?? '', address: x.address ?? '' });
    setOpen(false);
  };
  return (
    <section className="panel inv-block">
      <h2 className="inv-h">{t('Пациент')}</h2>
      <div className="inv-pat">
        <div className="inv-pat__fio">
          <Field label={t('ФИО')}>
            <input
              className="input" value={p.fio} placeholder={t('Начните вводить фамилию')} autoComplete="off"
              role="combobox" aria-expanded={found.length > 0} aria-controls="inv-pat-list"
              onChange={(e) => { patch({ fio: e.target.value, id: undefined }); setOpen(true); setHi(0); }}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              onKeyDown={(e) => {
                if (!found.length) return;
                if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hi + 1) % found.length); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hi + found.length - 1) % found.length); }
                if (e.key === 'Enter') { e.preventDefault(); choose(found[hi]); }
                if (e.key === 'Escape') setOpen(false);
              }}
            />
          </Field>
          {found.length > 0 && (
            <ul className="inv-sugg" id="inv-pat-list" role="listbox">
              {found.map((x, i) => (
                <li key={x.id} role="option" aria-selected={i === hi} className={i === hi ? 'is-hi' : ''} onMouseDown={(e) => { e.preventDefault(); choose(x); }} onMouseEnter={() => setHi(i)}>
                  <span>{x.fullName}</span>
                  <span className="muted">{[x.birthDate && dateRu(x.birthDate), x.phone].filter(Boolean).join(' · ')}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Field label={t('Дата рождения')}><input className="input" type="date" value={p.birthDate} onChange={(e) => patch({ birthDate: e.target.value })} /></Field>
        <Field label={t('Пол')}><Segmented size="sm" options={[{ value: 'F', label: t('Ж') }, { value: 'M', label: t('М') }]} value={p.sex as 'F' | 'M'} onChange={(v) => patch({ sex: v })} /></Field>
        <Field label={t('Телефон')}><input className="input mono" inputMode="tel" value={p.phone} placeholder="+998" onChange={(e) => patch({ phone: e.target.value })} onBlur={() => patch({ phone: normalizePhone(p.phone) })} /></Field>
        <div className="inv-pat__addr"><Field label={t('Адрес')}><input className="input" value={p.address} placeholder={t('Город, район, улица, дом')} onChange={(e) => patch({ address: e.target.value })} /></Field></div>
      </div>
    </section>
  );
}

function ServiceRow({ p, on }: { p: PriceEntry; on: boolean }) {
  const label = local(invName(p));
  return (
    <button type="button" className={`inv-row${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => togglePrice(p)}>
      <span className="inv-row__box" aria-hidden="true">{on && <Icon name="check" size={13} />}</span>
      <span className="inv-row__name">{label}</span>
      <span className="inv-row__price mono">{p.price && !p.priceMax ? p.price.toLocaleString('ru-RU') : noteText(p.note).replace(/ с[уў]м$/, '')}</span>
    </button>
  );
}

function SettingsPanel({ value, onSaved, onClose }: { value: InvoiceSettings; onSaved: (s: InvoiceSettings) => void; onClose: () => void }) {
  const t = useT();
  const [s, setS] = useState<InvoiceSettings>(() => JSON.parse(JSON.stringify(value)) as InvoiceSettings);
  const [busy, setBusy] = useState(false);
  const clinic = (k: keyof InvoiceSettings['clinic'], label: string) => (
    <Field label={label}><input className="input" value={s.clinic[k]} onChange={(e) => setS({ ...s, clinic: { ...s.clinic, [k]: e.target.value } })} /></Field>
  );
  const doctor = (i: number, d: Partial<InvoiceDoctor>) => setS({ ...s, doctors: s.doctors.map((x, j) => (j === i ? { ...x, ...d } : x)) });
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      onSaved(await saveInvoiceSettings(s));
      toast(t('Настройки счёта сохранены'), 'success');
      onClose();
    } catch (e) {
      toast(`${t('Не удалось сохранить')}: ${(e as Error).message}`, 'danger');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel inv-block inv-set">
      <div className="inv-set__cols">
        <div className="inv-set__col">
          <h2 className="inv-h">{t('Данные клиники в счёте')}</h2>
          {clinic('address', t('Адрес (русский)'))}
          {clinic('addressUz', t('Адрес (узбекский)'))}
          {clinic('phone', t('Телефон'))}
          {clinic('instagram', 'Instagram')}
          {clinic('site', t('Сайт'))}
        </div>
        <div className="inv-set__col">
          <h2 className="inv-h">{t('Врачи и цена консультации')}</h2>
          {s.doctors.map((d, i) => (
            <div key={d.id} className="inv-set__doc">
              <input className="input" aria-label={t('ФИО врача')} placeholder={t('ФИО врача')} value={d.name} onChange={(e) => doctor(i, { name: e.target.value })} />
              <MoneyInput value={d.price} label={`${t('Цена')}: ${d.name}`} onChange={(price) => doctor(i, { price })} />
              <input className="input inv-set__title" aria-label={t('Специальность (рус.)')} placeholder={t('Специальность (рус.)')} value={d.title} onChange={(e) => doctor(i, { title: e.target.value })} />
              <input className="input inv-set__title" aria-label={t('Специальность (узб.)')} placeholder={t('Специальность (узб.)')} value={d.titleUz} onChange={(e) => doctor(i, { titleUz: e.target.value })} />
              <button type="button" className="v-btn v-btn--soft v-btn--sm inv-x" title={t('Убрать из списка')} aria-label={`${t('Убрать из списка')}: ${d.name}`} onClick={() => setS({ ...s, doctors: s.doctors.filter((_, j) => j !== i) })}><Icon name="x" size={16} /></button>
            </div>
          ))}
          <button type="button" className="v-btn v-btn--soft v-btn--sm" onClick={() => setS({ ...s, doctors: [...s.doctors, { id: `d${Date.now().toString(36)}`, name: '', title: '', titleUz: '', price: 200000 }] })}><Icon name="plus" size={16} /> {t('Добавить врача')}</button>
        </div>
      </div>
      <div className="inv-set__foot">
        <button type="button" className="v-btn v-btn--ink" disabled={busy} onClick={() => void save()}>{t('Сохранить')}</button>
        <button type="button" className="v-btn v-btn--line" onClick={onClose}>{t('Отмена')}</button>
      </div>
    </section>
  );
}

export function InvoicePage({ id }: { id: string | null }) {
  const t = useT();
  const d = useStore(draft, (s) => s);
  const [settings, setSettings] = useState<InvoiceSettings>(DEFAULT_INVOICE_SETTINGS);
  const [recent, setRecent] = useState<Invoice[]>([]);
  const [patients, setPatients] = useState<PatientBrief[]>([]);
  const [setOpen, setSetOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchInvoices().then((r) => { setSettings(r.settings); setRecent(r.invoices); }).catch((e) => toast(`${t('Не удалось загрузить счета')}: ${(e as Error).message}`, 'danger'));
    fetchPatients().then(setPatients).catch(() => { /* данные пациента можно ввести вручную */ });
  }, []);

  // «Счёт» в меню после выписанного счёта начинает новый: прежний нельзя случайно переписать на другого пациента
  useEffect(() => {
    if (!id) { if (draft.get().id) reset(); return; }
    if (draft.get().id === id) return;
    getInvoice(id)
      .then((x) => reset({ id: x.id, number: x.number, date: x.date, patient: { ...x.patient }, items: x.items.map((i) => ({ ...i })) }))
      .catch((e) => { toast(`${t('Не удалось открыть счёт')}: ${(e as Error).message}`, 'danger'); navigate('/invoice'); });
  }, [id]);

  const items = sortItems(d.items);
  const total = invoiceTotal(items);
  const codes = useMemo(() => new Set(d.items.map((x) => x.code)), [d.items]);
  const found = useMemo(() => searchServices(q), [q, t]);
  const missing = items.filter((x) => !x.price).length;
  const dirtyNew = !d.id && (d.items.length > 0 || !!d.patient.fio);

  const issue = async () => {
    if (busy || !items.length || missing) return;
    setBusy(true);
    try {
      const inv = await saveInvoice(d.id, { date: d.date, patient: { ...d.patient, phone: normalizePhone(d.patient.phone) }, items });
      draft.set((s) => { s.id = inv.id; s.number = inv.number; });
      navigate(`/invoice/${inv.id}/print/${getLang()}`);
    } catch (e) {
      toast(`${t('Счёт не сохранён')}: ${(e as Error).message}`, 'danger');
      setBusy(false);
    }
  };
  const startNew = () => {
    if (dirtyNew && !window.confirm(t('Очистить выбор и начать новый счёт?'))) return;
    reset();
    setQ('');
    navigate('/invoice');
  };
  const remove = async (x: Invoice) => {
    if (!window.confirm(t('Удалить счёт № {n}?', { n: invoiceNo(x.number) }))) return;
    try {
      await deleteInvoice(x.id);
      setRecent((xs) => xs.filter((y) => y.id !== x.id));
      if (draft.get().id === x.id) { reset(); navigate('/invoice'); }
    } catch (e) {
      toast(`${t('Не удалось удалить')}: ${(e as Error).message}`, 'danger');
    }
  };
  const addCustom = () => { setItems((xs) => [...xs, itemCustom(q.trim())]); setQ(''); };

  return (
    <div className="page">
      <TopBar title={t('Анализы / Счёт')} />
      <div className="page__body inv-page">
        <div className="inv-top">
          <h1 className="q-title">{d.number ? t('Счёт № {n}', { n: invoiceNo(d.number) }) : t('Анализы / Счёт')}</h1>
          <div className="inv-top__btns">
            <button type="button" className="v-btn v-btn--line" onClick={() => setSetOpen((v) => !v)} aria-expanded={setOpen}>{t('Клиника и врачи')}</button>
            <button type="button" className="v-btn v-btn--line" onClick={startNew}><Icon name="plus" size={18} /> {t('Новый счёт')}</button>
          </div>
        </div>
        {setOpen && <SettingsPanel value={settings} onSaved={setSettings} onClose={() => setSetOpen(false)} />}
        <div className="inv-grid">
          <div className="inv-main">
            <PatientBlock patients={patients} />

            <section className="panel inv-block">
              <h2 className="inv-h">{t('Консультация врача')}</h2>
              <div className="inv-docs">
                {settings.doctors.map((x) => {
                  const it = d.items.find((i) => i.id === `doc:${x.id}`);
                  return (
                    <button key={x.id} type="button" className={`inv-doc${it ? ' is-on' : ''}`} aria-pressed={!!it} onClick={() => toggleDoctor(x)}>
                      <span className="inv-row__box" aria-hidden="true">{it && <Icon name="check" size={13} />}</span>
                      <span className="inv-doc__name">{x.name}{x.title && <small>{(getLang() === 'uz' && x.titleUz) || x.title}</small>}</span>
                      <span className="inv-row__price mono">{(it?.price || x.price).toLocaleString('ru-RU')}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="panel inv-block">
              <div className="inv-find">
                <h2 className="inv-h">{t('Анализы и услуги')}</h2>
                <div className="inv-find__box">
                  <Icon name="search" size={18} />
                  <input
                    ref={search} className="input" value={q} placeholder={t('Найти: ТТГ, витамин D, чистка лица…')} aria-label={t('Поиск анализов и услуг')}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setQ('');
                      if (e.key === 'Enter' && found.length) { togglePrice(found[0]); setQ(''); }
                    }}
                  />
                  {q && <button type="button" className="inv-find__x" aria-label={t('Очистить поиск')} onClick={() => { setQ(''); search.current?.focus(); }}><Icon name="x" size={16} /></button>}
                </div>
              </div>
              {q.trim() ? (
                <div className="inv-found">
                  {found.map((p) => <ServiceRow key={p.code} p={p} on={codes.has(p.code)} />)}
                  {!found.length && <p className="muted">{t('В прейскуранте такого нет.')}</p>}
                  <button type="button" className="v-btn v-btn--dashed" onClick={addCustom}><Icon name="plus" size={16} /> {t('Добавить «{name}» со своей ценой', { name: q.trim() })}</button>
                </div>
              ) : (
                <div className="inv-groups">
                  {LAB_GROUPS.map((g) => (
                    <div key={g.title} className="inv-group">
                      <h3>{getLang() === 'uz' ? g.titleUz : g.title}</h3>
                      {g.codes.map((c) => { const p = findPrice(c); return p ? <ServiceRow key={c} p={p} on={codes.has(c)} /> : null; })}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <aside className="inv-side">
            <section className="panel inv-block inv-cart">
              <div className="inv-cart__head">
                <h2 className="inv-h">{t('К оплате')}</h2>
                <input className="input inv-cart__date" type="date" aria-label={t('Дата счёта')} value={d.date} onChange={(e) => e.target.value && draft.set((s) => { s.date = e.target.value; })} />
              </div>
              {!items.length && <p className="muted inv-cart__empty">{t('Отметьте врача и анализы слева — они появятся здесь.')}</p>}
              <ul className="inv-lines">
                {items.map((it) => {
                  const note = it.code ? findPrice(it.code)?.note : undefined;
                  return (
                    <li key={it.id} className="inv-line">
                      <span className="inv-line__name">{local(it)}</span>
                      <button type="button" className="inv-line__x" aria-label={`${t('Убрать')}: ${local(it)}`} title={t('Убрать')} onClick={() => removeItem(it.id)}><Icon name="x" size={15} /></button>
                      {!it.price && note && <span className="inv-line__note">{t('в прайсе: {note}', { note: noteText(note) })}</span>}
                      <span className="inv-line__ctl">
                        <Stepper value={it.qty} min={1} onChange={(qty) => patchItem(it.id, { qty: Math.min(qty, 999) })} />
                        <MoneyInput value={it.price} label={`${t('Цена')}: ${local(it)}`} onChange={(price) => patchItem(it.id, { price })} />
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div className="inv-total"><span>{t('Итого')}</span><strong className="mono">{money(total)}</strong></div>
              {missing > 0 && <p className="danger inv-cart__miss">{t('Впишите цену в выделенных строках')}</p>}
              <button type="button" className="v-btn v-btn--ink v-btn--lg v-btn--block" disabled={busy || !items.length || missing > 0} onClick={() => void issue()}>
                <Icon name="printer" size={18} /> {busy ? t('Сохраняю…') : t('Открыть счёт для печати')}
              </button>
            </section>

            {recent.length > 0 && (
              <section className="panel inv-block">
                <h2 className="inv-h">{t('Последние счета')}</h2>
                <ul className="inv-recent">
                  {recent.slice(0, 10).map((x) => (
                    <li key={x.id}>
                      <button type="button" className="inv-recent__open" onClick={() => navigate(`/invoice/${x.id}/print/${getLang()}`)}>
                        <span className="mono">№ {invoiceNo(x.number)}</span>
                        <span className="inv-recent__fio">{x.patient.fio || t('Без имени')}</span>
                        <span className="muted">{dateRu(x.date)} · {money(x.total)}</span>
                      </button>
                      <button type="button" className="inv-line__x" title={t('Удалить')} aria-label={`${t('Удалить')}: № ${invoiceNo(x.number)}`} onClick={() => void remove(x)}><Icon name="trash" size={15} /></button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        </div>
        <div className="inv-bar">
          <span>{t('Итого')}: <strong className="mono">{money(total)}</strong></span>
          <button type="button" className="v-btn v-btn--ink" disabled={busy || !items.length || missing > 0} onClick={() => void issue()}><Icon name="printer" size={18} /> {t('Открыть счёт для печати')}</button>
        </div>
      </div>
    </div>
  );
}
