import { useEffect, useMemo, useState } from 'react';
import { createPatient, deleteEncounter, fetchPatients, fetchQueue, newVisit, newVisitFor, updatePatient, type PatientBrief, type QueueItem } from '../lib/api';
import { navigate } from '../lib/router';
import { toast } from '../state';
import { Checkbox, Field, Segmented } from '../components/ui/controls';
import { Icon } from '../components/ui/Icon';
import { TopBar } from '../components/ui/TopBar';
import { dateRu, timeHHMM } from '../lib/format';
import { ageText, dayMonth, plural, useT } from '../lib/i18n';
import { normalizePhone, phoneText } from '../lib/phone';
import type { Patient } from '../types';

const isDone = (s: QueueItem['status']) => s === 'COMPLETED' || s === 'SIGNED';
const GROUPS: { key: string; title: string; match: (s: QueueItem['status']) => boolean }[] = [
  { key: 'now', title: 'На приёме', match: (s) => s === 'IN_PROGRESS' },
  { key: 'wait', title: 'Ожидают', match: (s) => s === 'WAITING' },
  { key: 'done', title: 'Завершены сегодня', match: isDone },
];

/** Поиск по фамилии, телефону или номеру карты: каждое слово запроса должно найтись. */
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');
function matcher(q: string) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  const digits = q.replace(/\D/g, '');
  return (p: { fullName: string; phone?: string; cardNumber: string }) => {
    if (digits.length >= 4 && `${p.phone ?? ''} ${p.cardNumber}`.replace(/\D/g, '').includes(digits)) return true;
    const text = norm(`${p.fullName} ${p.cardNumber}`);
    return words.length > 0 && words.every((w) => text.includes(w));
  };
}

function BaseRow({ p, busy, onVisit }: { p: PatientBrief; busy: boolean; onVisit: () => void }) {
  const t = useT();
  const v = p.lastVisit;
  const open = !!v && !isDone(v.status);
  return (
    <li className="q-row">
      <div className="q-row__who">
        <span className="q-row__name">{p.fullName}</span>
        <span className="q-row__meta">
          <span>{p.sex === 'M' ? t('М') : t('Ж')}, {p.birthDate ? dateRu(p.birthDate) : ageText(p.age)}</span>
          {p.phone && <span className="mono">{phoneText(p.phone)}</span>}
          <span className="mono">{p.cardNumber}</span>
        </span>
      </div>
      <div className="q-row__info">
        {v ? <span className="q-row__dx">{t('Последний визит {date}', { date: dateRu(v.date) })}{v.diagnosis ? `, ${v.diagnosis}` : ''}</span> : <span className="q-row__dx">{t('Визитов ещё не было')}</span>}
      </div>
      <div className="q-row__actions">
        <button type="button" className="v-btn v-btn--line" disabled={busy} onClick={onVisit}>{busy ? t('Создаю визит…') : open ? t('Открыть визит') : v ? t('Повторный приём') : t('Начать приём')}</button>
      </div>
    </li>
  );
}

function NewPatientForm({ patients, onCreated, onExisting, onClose }: { patients: PatientBrief[]; onCreated: (encId: string, start: boolean) => void; onExisting: (p: PatientBrief) => void; onClose: () => void }) {
  const [f, setF] = useState({ fullName: '', birthDate: '', sex: 'F' as 'F' | 'M', fitzpatrick: '' as Patient['fitzpatrick'], phone: '+998', address: '', weightKg: 0, allergies: '', pregnant: false, consent: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = useT();
  // тот же человек уже есть в базе — предлагаем повторный приём вместо второй карты
  const same = useMemo(() => (f.fullName.trim().length > 2 ? patients.filter(matcher(f.fullName)).slice(0, 3) : []), [patients, f.fullName]);
  const submit = async (start: boolean) => {
    if (busy) return; // двойной клик не создаёт двух пациентов
    setBusy(true);
    setError('');
    try {
      const r = await createPatient({
        fullName: f.fullName, birthDate: f.birthDate, sex: f.sex, fitzpatrick: f.fitzpatrick, phone: normalizePhone(f.phone), address: f.address.trim(),
        weightKg: f.weightKg, allergies: f.allergies.split(',').map((a) => a.trim()).filter(Boolean),
        isPregnantOrLactating: f.sex === 'F' && f.pregnant, communicationConsent: f.consent,
      });
      toast(t('Пациент добавлен в очередь'), 'success');
      onCreated(r.encounterId, start);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const ready = !busy && !!f.fullName.trim() && !!f.birthDate;
  return (
    <form className="q-new" onSubmit={(e) => { e.preventDefault(); if (ready) void submit(false); }}>
      <div className="q-new__head">
        <h2 className="q-h">{t('Новый пациент')}</h2>
        <button type="button" className="icon-btn" aria-label={t('Закрыть')} title={t('Закрыть')} onClick={onClose}><Icon name="x" size={20} /></button>
      </div>
      <div className="q-new__grid">
        <div className="q-new__wide"><Field label={t('ФИО')}><input className="input" autoFocus value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} placeholder={t('Фамилия Имя Отчество')} /></Field></div>
        <Field label={t('Дата рождения')}><input className="input" type="date" value={f.birthDate} onChange={(e) => setF({ ...f, birthDate: e.target.value })} /></Field>
        <Field label={t('Пол')}><Segmented options={[{ value: 'F', label: t('Ж') }, { value: 'M', label: t('М') }]} value={f.sex} onChange={(v) => setF({ ...f, sex: v })} /></Field>
        {same.length > 0 && (
          <div className="q-new__same" role="status">
            <strong>{t('Уже есть в базе')}</strong>
            {same.map((p) => (
              <button key={p.id} type="button" onClick={() => onExisting(p)}>
                <span>{p.fullName}{p.birthDate ? `, ${dateRu(p.birthDate)}` : ''}</span><span className="q-new__go">{t('Повторный приём')}</span>
              </button>
            ))}
          </div>
        )}
        <Field label={t('Телефон')}><input className="input mono" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <div className="q-new__wide2"><Field label={t('Адрес')}><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder={t('Город, район, улица, дом')} /></Field></div>
        <Field label={t('Вес, кг')}><input className="input mono" type="number" min={1} max={300} value={f.weightKg || ''} placeholder="—" onChange={(e) => setF({ ...f, weightKg: Number(e.target.value) })} /></Field>
        <div className="q-new__wide2"><Field label={t('Аллергии (через запятую)')}><input className="input" value={f.allergies} onChange={(e) => setF({ ...f, allergies: e.target.value })} placeholder={t('Лидокаин, Пенициллины')} /></Field></div>
        <Field label={t('Фототип')}>
          <select className="select" value={f.fitzpatrick} onChange={(e) => setF({ ...f, fitzpatrick: e.target.value as Patient['fitzpatrick'] })}>
            <option value="">—</option>
            {['I', 'II', 'III', 'IV', 'V', 'VI'].map((x) => <option key={x}>{x}</option>)}
          </select>
        </Field>
      </div>
      <div className="q-new__checks">
        {f.sex === 'F' && <Checkbox checked={f.pregnant} onChange={(v) => setF({ ...f, pregnant: v })}>{t('Беременность / лактация')}</Checkbox>}
        <Checkbox checked={f.consent} onChange={(v) => setF({ ...f, consent: v })}>{t('Подписано ИДС на передачу документов по каналам связи')}</Checkbox>
      </div>
      {error && <p className="danger" role="alert">{error}</p>}
      <div className="q-new__foot">
        <button type="submit" className="v-btn v-btn--ink" disabled={!ready}><Icon name="plus" size={18} /> {t('Добавить в очередь')}</button>
        <button type="button" className="v-btn v-btn--line" disabled={!ready} onClick={() => void submit(true)}>{t('Добавить и начать приём')}</button>
      </div>
    </form>
  );
}

export function QueuePage() {
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [patients, setPatients] = useState<PatientBrief[]>([]);
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [opening, setOpening] = useState<string | null>(null); // визит создаётся — кнопка занята
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addrEdit, setAddrEdit] = useState<{ id: string; patientId: string; value: string } | null>(null);
  const t = useT();
  const load = () => fetchQueue().then(setItems).catch(() => setItems((xs) => xs ?? []));
  const loadBase = () => fetchPatients().then(setPatients).catch(() => { /* поиск по базе недоступен — очередь работает */ });
  useEffect(() => {
    void load();
    void loadBase();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, []);

  const startVisit = async (key: string, create: () => Promise<{ encounterId: string }>) => {
    if (opening) return;
    setOpening(key);
    try {
      navigate(`/encounter/${(await create()).encounterId}`);
    } catch (e) {
      toast(`${t('Не удалось создать визит')}: ${(e as Error).message}`, 'danger');
      setOpening(null);
    }
  };
  const remove = async (x: QueueItem) => {
    const msg = isDone(x.status)
      ? t('Удалить {name} из очереди? Протокол этого приёма будет удалён без возможности восстановления.', { name: x.patient.fullName })
      : t('Удалить {name} из очереди?', { name: x.patient.fullName });
    if (!window.confirm(msg)) return;
    setBusyId(x.id);
    try {
      await deleteEncounter(x.id);
      setItems((xs) => (xs ?? []).filter((y) => y.id !== x.id));
      toast(t('Пациент удалён из очереди'), 'success');
    } catch (e) {
      toast(`${t('Не удалось удалить')}: ${(e as Error).message}`, 'danger');
    } finally {
      setBusyId(null);
      void load();
      void loadBase();
    }
  };
  const saveAddress = async () => {
    if (!addrEdit) return;
    const { id, patientId, value } = addrEdit;
    setBusyId(id);
    try {
      await updatePatient(patientId, { address: value.trim() });
      setItems((xs) => (xs ?? []).map((x) => (x.patient.id === patientId ? { ...x, patient: { ...x.patient, address: value.trim() } } : x)));
      setAddrEdit(null);
    } catch (e) {
      toast(`${t('Не удалось сохранить адрес')}: ${(e as Error).message}`, 'danger');
    } finally {
      setBusyId(null);
    }
  };

  const list = items ?? [];
  const count = (s: QueueItem['status']) => list.filter((x) => x.status === s).length;
  const inProgress = count('IN_PROGRESS');
  const waiting = count('WAITING');
  const finished = list.length - inProgress - waiting;
  const query = q.trim();
  const fits = useMemo(() => matcher(query), [query]);
  const shown = query ? list.filter((x) => fits(x.patient)) : list;
  const inQueue = new Set(list.map((x) => x.patient.id));
  const fromBase = query.length > 1 ? patients.filter((p) => !inQueue.has(p.id) && fits(p)).slice(0, 8) : [];
  const day = dayMonth(new Date());
  const today = new Date().toDateString();

  const row = (x: QueueItem, primary: boolean) => {
    const p = x.patient;
    const done = isDone(x.status);
    const since = x.createdAt ? new Date(x.createdAt) : null;
    const when = x.status === 'IN_PROGRESS' && x.startedAt ? t('начат в {time}', { time: timeHHMM(x.startedAt) })
      : x.status === 'WAITING' && since ? (since.toDateString() === today ? t('ждёт с {time}', { time: timeHHMM(since) }) : t('записан {date}', { date: dateRu(since) }))
        : done ? t('завершён в {time}', { time: timeHHMM(x.updatedAt) }) : '';
    return (
      <li key={x.id} className={`q-row is-${x.status.toLowerCase()}`}>
        <div className="q-row__who">
          <button type="button" className="q-row__name" onClick={() => navigate(`/encounter/${x.id}`)}>{p.fullName}</button>
          <span className="q-row__meta">
            <span>{p.sex === 'F' ? t('Ж') : t('М')}, {ageText(p.age)}, {x.appointmentType === 'PRIMARY' ? t('первичный') : t('повторный')}</span>
            {p.phone && <span className="mono">{phoneText(p.phone)}</span>}
            <span className="mono">{p.cardNumber}</span>
          </span>
          {addrEdit?.id === x.id ? (
            <span className="q-row__addr-edit">
              <input
                className="input" autoFocus value={addrEdit.value} maxLength={300} placeholder={t('Город, район, улица, дом')} aria-label={t('Адрес')}
                onChange={(e) => setAddrEdit({ ...addrEdit, value: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') void saveAddress(); if (e.key === 'Escape') setAddrEdit(null); }}
              />
              <button type="button" className="v-btn v-btn--ink v-btn--sm" disabled={busyId === x.id} onClick={() => void saveAddress()}>{t('Сохранить')}</button>
              <button type="button" className="v-btn v-btn--soft v-btn--sm" onClick={() => setAddrEdit(null)}>{t('Отмена')}</button>
            </span>
          ) : (
            <button type="button" className="q-row__addr" onClick={() => setAddrEdit({ id: x.id, patientId: p.id, value: p.address ?? '' })} title={t('Изменить адрес')}>
              <Icon name="pin" size={15} />
              {p.address ? <span>{p.address}</span> : <span className="q-row__addr-add">{t('Добавить адрес')}</span>}
            </button>
          )}
        </div>
        <div className="q-row__info">
          {p.allergies.length > 0 && <span className="q-warn" title={p.allergies.join(', ')}><Icon name="alert" size={16} /> <span>{t('Аллергия')}: {p.allergies.join(', ').toLowerCase()}</span></span>}
          {p.isPregnantOrLactating && <span className="q-warn"><Icon name="alert" size={16} /> <span>{t('Беременность / лактация')}</span></span>}
          {x.diagnosis && <span className="q-row__dx">{x.diagnosis}</span>}
        </div>
        <div className="q-row__when">
          <span>{when}</span>
          {x.doctor && <span className="q-row__doctor">{x.doctor}</span>}
        </div>
        <div className="q-row__actions">
          {done && <button type="button" className="v-btn v-btn--soft" disabled={!!opening} onClick={() => void startVisit(x.id, () => newVisit(x.id))}>{opening === x.id ? t('Создаю визит…') : t('Повторный визит')}</button>}
          <button type="button" className={`v-btn ${primary ? 'v-btn--ink' : 'v-btn--line'}`} onClick={() => navigate(`/encounter/${x.id}`)}>
            {x.status === 'IN_PROGRESS' ? t('Продолжить') : x.status === 'WAITING' ? t('Начать приём') : t('Открыть карту')}
          </button>
          <button type="button" className="icon-btn q-row__del" disabled={busyId === x.id || x.status === 'SIGNED'} onClick={() => void remove(x)}
            title={x.status === 'SIGNED' ? t('Подписанный протокол удалить нельзя') : t('Удалить из очереди')} aria-label={`${t('Удалить из очереди')}: ${p.fullName}`}>
            <Icon name="trash" size={18} />
          </button>
        </div>
      </li>
    );
  };

  return (
    <div className="page">
      <TopBar title={t('Приём на {day}', { day: dateRu(Date.now()) })} />
      <div className="page__body q-page">
        <div className="q-head">
          <div>
            <h1 className="q-title">{t('Приём на {day}', { day })}</h1>
            <p className="q-sub">
              {[
                inProgress && `${inProgress} ${t('на приёме')}`,
                waiting && `${waiting} ${plural(waiting, 'ожидает', 'ожидают', 'ожидают', 'кутмоқда')}`,
                finished && `${finished} ${t('завершено')}`,
              ].filter(Boolean).join(', ') || t('пока никого')}
            </p>
          </div>
          <label className="q-search">
            <Icon name="search" size={18} />
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQ(''); }} placeholder={t('Найти пациента: фамилия, телефон, № карты')} aria-label={t('Найти пациента в очереди и в базе клиники')} />
            {q && <button type="button" aria-label={t('Очистить поиск')} onClick={() => setQ('')}><Icon name="x" size={16} /></button>}
          </label>
          <button type="button" className={`v-btn ${newOpen ? 'v-btn--line' : 'v-btn--ink'}`} aria-expanded={newOpen} onClick={() => setNewOpen((v) => !v)}>
            <Icon name={newOpen ? 'x' : 'plus'} size={18} /> {newOpen ? t('Закрыть') : t('Новый пациент')}
          </button>
        </div>
        {newOpen && (
          <NewPatientForm
            patients={patients}
            onClose={() => setNewOpen(false)}
            onExisting={(p) => void startVisit(p.id, () => newVisitFor(p.id))}
            onCreated={(id, start) => { setNewOpen(false); void load(); void loadBase(); if (start) navigate(`/encounter/${id}`); }}
          />
        )}
        {items === null && <p className="muted">{t('Загрузка…')}</p>}
        {items !== null && !query && list.length === 0 && <p className="q-empty">{t('Сегодня в очереди никого нет. Добавьте пациента кнопкой «Новый пациент» или найдите прежнего в поиске.')}</p>}
        {GROUPS.map((g) => {
          const rows = shown.filter((x) => g.match(x.status)).sort((a, b) => (g.key === 'done' ? b.updatedAt.localeCompare(a.updatedAt) : (a.createdAt ?? '').localeCompare(b.createdAt ?? '')));
          if (!rows.length) return null;
          return (
            <section key={g.key} className={`q-group q-group--${g.key}`} aria-label={t(g.title)}>
              <h2 className="q-h">{t(g.title)} <span>{rows.length}</span></h2>
              <ul className="q-list">{rows.map((x, i) => row(x, g.key === 'now' || (g.key === 'wait' && i === 0 && !inProgress && !newOpen)))}</ul>
            </section>
          );
        })}
        {query && (
          <section className="q-group" aria-label={t('В базе клиники')}>
            <h2 className="q-h">{t('В базе клиники')} <span>{fromBase.length}</span></h2>
            {fromBase.length > 0
              ? <ul className="q-list">{fromBase.map((p) => <BaseRow key={p.id} p={p} busy={opening === p.id} onVisit={() => void startVisit(p.id, () => newVisitFor(p.id))} />)}</ul>
              : <p className="q-empty">{t('Среди прежних пациентов никого не нашлось. Проверьте написание или добавьте нового пациента.')}</p>}
          </section>
        )}
      </div>
    </div>
  );
}
