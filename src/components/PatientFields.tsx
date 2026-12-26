import { useState, type ReactNode } from 'react';
import type { PatientBrief } from '../lib/api';
import type { InvoicePatient } from '../data/invoice';
import { dateRu } from '../lib/format';
import { useT } from '../lib/i18n';
import { normalizePhone } from '../lib/phone';
import { Field, Segmented } from './ui/controls';
import { useLateClose } from './ui/lateClose';

/** Данные пациента для счёта и листа назначений: фамилия ищется в базе, остальное подставляется или вписывается. */
export function PatientFields({ value: p, patients, onChange, onPick, children }: {
  value: InvoicePatient;
  patients: PatientBrief[];
  onChange: (p: Partial<InvoicePatient>) => void;
  /** Пациент выбран из базы. */
  onPick?: (x: PatientBrief) => void;
  /** Дополнительные поля в той же сетке. */
  children?: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const { stay, later } = useLateClose(() => setOpen(false));
  const q = p.fio.trim().toLowerCase();
  const found = open && q.length > 1 && !p.id
    ? patients.filter((x) => q.split(/\s+/).every((w) => x.fullName.toLowerCase().includes(w))).slice(0, 6)
    : [];
  const choose = (x: PatientBrief) => {
    onChange({ id: x.id, fio: x.fullName, birthDate: x.birthDate ?? '', sex: x.sex ?? '', phone: x.phone ?? '', address: x.address ?? '' });
    onPick?.(x);
    setOpen(false);
  };
  return (
    <div className="inv-pat">
      <div className="inv-pat__fio">
        <Field label={t('ФИО')}>
          <input
            className="input" value={p.fio} placeholder={t('Начните вводить фамилию')} autoComplete="off"
            role="combobox" aria-expanded={found.length > 0} aria-controls="inv-pat-list"
            onChange={(e) => { onChange({ fio: e.target.value, id: undefined }); stay(); setOpen(true); setHi(0); }}
            onFocus={() => { stay(); setOpen(true); }}
            onBlur={later}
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
      <Field label={t('Дата рождения')}><input className="input" type="date" value={p.birthDate} onChange={(e) => onChange({ birthDate: e.target.value })} /></Field>
      <Field label={t('Пол')}><Segmented size="sm" options={[{ value: 'F', label: t('Ж') }, { value: 'M', label: t('М') }]} value={p.sex as 'F' | 'M'} onChange={(v) => onChange({ sex: v })} /></Field>
      <Field label={t('Телефон')}><input className="input mono" inputMode="tel" value={p.phone} placeholder="+998" onChange={(e) => onChange({ phone: e.target.value })} onBlur={() => onChange({ phone: normalizePhone(p.phone) })} /></Field>
      <div className="inv-pat__addr"><Field label={t('Адрес')}><input className="input" value={p.address} placeholder={t('Город, район, улица, дом')} onChange={(e) => onChange({ address: e.target.value })} /></Field></div>
      {children}
    </div>
  );
}
