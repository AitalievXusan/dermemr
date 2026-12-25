import { useMemo, useState } from 'react';
import { addService, encounter, setPatientFacts, setServiceCategory, setServiceQty, ui, updateSoap, useEnc, useUi } from '../../state';
import { cdssCheck } from '../../lib/api';
import { EXTEMPORAL_TEMPLATES } from '../../data/extemporal';
import { DRUGS, findDrug } from '../../data/drugs';
import { getGuidelinesSync, matchGuidelines, useGuidelines } from '../../lib/guidelines';
import { searchPrice } from '../../data/priceList';
import { cumulativeDosePerKg, isotretinoinTarget } from '../../lib/calculators';
import { SLOT_LABEL, decimal } from '../../lib/format';
import { uid } from '../../lib/store';
import { Chip, Field, Segmented, Stepper } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { priceLabel, priceName, serviceName } from '../ui/Price';
import { SmartText } from '../ui/SmartText';
import type { BillingCategory, TimeSlot } from '../../types';
import { tr } from '../../lib/i18n';

const FORMS = ['Крем', 'Мазь', 'Гель', 'Лосьон', 'Эмульсия', 'Раствор', 'Спрей', 'Шампунь', 'Лак'];
const SLOTS: TimeSlot[] = ['MORNING', 'DAY', 'EVENING'];

function SlotPicker({ value, onChange }: { value: TimeSlot[]; onChange: (v: TimeSlot[]) => void }) {
  return (
    <div className="slots" role="group" aria-label={tr('Время суток')}>
      {SLOTS.map((s) => (
        <Chip key={s} active={value.includes(s)} onClick={() => onChange(value.includes(s) ? value.filter((x) => x !== s) : SLOTS.filter((x) => x === s || value.includes(x)))}>
          {SLOT_LABEL[s]}
        </Chip>
      ))}
    </div>
  );
}

/** Препарат есть в стандарте МЗ РУз для текущего диагноза (для запуска CDSS при выборе из подсказок). */
function inProtocol(name: string): boolean {
  const all = getGuidelinesSync();
  const code = encounter.get().soap.assessment.primaryDiagnosis.icd10Code;
  return !!all && !!code && matchGuidelines(all, code).some((g) => g.drugs.some((d) => d.n === name));
}

/** Ввод препарата: автокомплит из справочника + CDSS-проверка при выборе (SPEC §3.3). */
function DrugInput({ list, id, value, route }: { list: 'topicalTherapy' | 'systemicTherapy'; id: string; value: string; route: 'topical' | 'systemic' }) {
  const listId = `drugs-${route}`;
  return (
    <input
      className="input"
      list={listId}
      value={value}
      placeholder={tr('Препарат (МНН / торговое название)')}
      aria-label={tr('Препарат')}
      onChange={(e) => {
        const name = e.target.value;
        updateSoap((s) => {
          const item = (s.plan[list] as { id: string; drugName: string }[]).find((x) => x.id === id);
          if (item) item.drugName = name;
        });
        const exact = DRUGS.find((d) => d.name === name);
        if (exact || inProtocol(name)) {
          // POST /api/v1/cdss/check: аллергии, тератогенность, межлекарственные взаимодействия
          const { soap, encounterId, patient } = encounter.get();
          const current = [...soap.plan.topicalTherapy, ...soap.plan.systemicTherapy].filter((x) => x.id !== id).map((x) => x.drugName);
          void cdssCheck(encounterId, name, current, patient).then((alerts) => {
            if (alerts.length) ui.set((u) => { u.cdss = { alerts, drugName: name, target: { list, id } }; });
          });
        }
      }}
    />
  );
}

/** Автокомплит: локальный справочник + препараты из стандарта МЗ РУз для текущего диагноза. */
export function DrugDatalists() {
  const code = useEnc((s) => s.soap.assessment.primaryDiagnosis.icd10Code);
  const all = useGuidelines();
  const protocol = useMemo(() => {
    const ms = all && code ? matchGuidelines(all, code) : [];
    const names = (g: 'topical' | 'systemic') => [...new Set(ms.flatMap((m) => m.drugs.filter((d) => d.g === g).map((d) => d.n)))].filter((n) => !DRUGS.some((x) => x.name === n));
    return { topical: names('topical'), systemic: names('systemic') };
  }, [all, code]);
  return (
    <>
      <datalist id="drugs-topical">
        {DRUGS.filter((d) => d.route === 'topical').map((d) => <option key={d.name} value={d.name} />)}
        {protocol.topical.map((n) => <option key={`p-${n}`} value={n} label={tr('стандарт МЗ РУз')} />)}
      </datalist>
      <datalist id="drugs-systemic">
        {DRUGS.filter((d) => d.route !== 'topical').map((d) => <option key={d.name} value={d.name} />)}
        {protocol.systemic.map((n) => <option key={`p-${n}`} value={n} label={tr('стандарт МЗ РУз')} />)}
      </datalist>
    </>
  );
}

function IsotretinoinCalc({ dailyDoseMg, days }: { dailyDoseMg: number; days: number }) {
  const weight = useEnc((s) => s.patient.weightKg);
  const prior = useEnc((s) => s.soap.plan.isotretinoinPriorMg);
  const historyMg = useUi((s) => s.isoHistoryMg);
  const { minMg, maxMg } = isotretinoinTarget(weight);
  const plannedTotal = prior + dailyDoseMg * days;
  const perKg = cumulativeDosePerKg([{ dailyDoseMg: 1, days: plannedTotal }], weight);
  const scaleMax = maxMg * 1.15;
  const pct = (v: number) => (scaleMax > 0 ? `${Math.min(100, (v / scaleMax) * 100)}%` : '0%');
  return (
    <div className="iso">
      <div className="iso__row">
        <Field label={tr('Вес, кг')} inline>
          <input className={`input input--xs mono${weight ? '' : ' is-missing'}`} type="number" min={1} max={300} value={weight || ''} onChange={(e) => setPatientFacts({ weightKg: Number(e.target.value) || 0 })} />
        </Field>
        <Field label={tr('Уже принято, мг')} inline>
          <input className="input input--xs mono" type="number" min={0} value={prior} onChange={(e) => updateSoap((s) => { s.plan.isotretinoinPriorMg = Number(e.target.value); })} />
        </Field>
      </div>
      {historyMg > 0 && historyMg !== prior && (
        <button type="button" className="btn btn--ghost btn--xs" onClick={() => updateSoap((s) => { s.plan.isotretinoinPriorMg = historyMg; })}>
          {tr('По прошлым визитам принято {n} мг — учесть', { n: historyMg })}
        </button>
      )}
      <div className="iso__target">
        {tr('Целевая кумулятивная доза')} <span className="mono">{tr('120–150 мг/кг')}</span>{weight ? <> = <strong className="mono">{minMg}–{maxMg} {tr('мг')}</strong></> : <strong className="danger">. {tr('Укажите вес, чтобы рассчитать дозу.')}</strong>}
      </div>
      <div className="iso__bar" aria-label={tr('Прогресс кумулятивной дозы')}>
        <span className="iso__fill iso__fill--prior" style={{ width: pct(prior) }} />
        <span className="iso__fill" style={{ left: pct(prior), width: `calc(${pct(plannedTotal)} - ${pct(prior)})` }} />
        <span className="iso__tick" style={{ left: pct(minMg) }} />
        <span className="iso__tick" style={{ left: pct(maxMg) }} />
      </div>
      <div className="iso__legend mono">
        <span>{tr('принято {n} мг', { n: prior })}</span>
        <span>{tr('с этим курсом {n} мг', { n: plannedTotal })}{weight ? `, ${decimal(perKg)} ${tr('мг/кг')}` : ''}</span>
      </div>
    </div>
  );
}

export function ServiceSearch() {
  const [q, setQ] = useState('');
  const results = searchPrice(q);
  return (
    <div className="combo">
      <span className="combo__icon"><Icon name="search" size={14} /></span>
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Анализы, исследования, манипуляции…')} aria-label={tr('Поиск по прайсу')} />
      {results.length > 0 && (
        <div className="combo__list" role="listbox">
          {results.map((r) => (
            <button key={r.code} type="button" className="combo__item" onMouseDown={(e) => { e.preventDefault(); addService(r, r.defaultCategory, 'AUTO_FROM_SOAP'); setQ(''); }}>
              <span className="mono">{r.code}</span> {priceName(r)} <span className="combo__price mono">{priceLabel(r)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Строка наружного назначения (редактор). */
export function TopicalRx({ i }: { i: number }) {
  const t = useEnc((s) => s.soap.plan.topicalTherapy[i]);
  if (!t) return null;
  return (
    <div className="rx">
      <div className="rx__line">
        <select className="select" value={t.form} aria-label={tr('Форма')} onChange={(e) => updateSoap((s) => { s.plan.topicalTherapy[i].form = e.target.value; })}>
          {FORMS.map((f) => <option key={f} value={f}>{tr(f)}</option>)}
        </select>
        <DrugInput list="topicalTherapy" id={t.id} value={t.drugName} route="topical" />
        <button type="button" className="icon-btn" aria-label={tr('Удалить назначение')} onClick={() => updateSoap((s) => { s.plan.topicalTherapy.splice(i, 1); })}><Icon name="trash" size={14} /></button>
      </div>
      <div className="rx__line">
        <input className="input" value={t.applicationZone} placeholder={tr('Зона нанесения')} aria-label={tr('Зона нанесения')} onChange={(e) => updateSoap((s) => { s.plan.topicalTherapy[i].applicationZone = e.target.value; })} />
        <input className="input" value={t.frequency} placeholder={tr('Кратность')} aria-label={tr('Кратность')} onChange={(e) => updateSoap((s) => { s.plan.topicalTherapy[i].frequency = e.target.value; })} />
      </div>
      <div className="rx__line">
        <SlotPicker value={t.timeOfDaySlot} onChange={(v) => updateSoap((s) => { s.plan.topicalTherapy[i].timeOfDaySlot = v; })} />
        <input className="input" value={t.method} placeholder={tr('Способ')} aria-label={tr('Способ')} onChange={(e) => updateSoap((s) => { s.plan.topicalTherapy[i].method = e.target.value; })} />
        <label className="rx__days"><input className="input input--xs mono" type="number" min={1} value={t.durationDays} aria-label={tr('Длительность курса, дней')} onChange={(e) => updateSoap((s) => { s.plan.topicalTherapy[i].durationDays = Number(e.target.value); })} /> {tr('дн.')}</label>
      </div>
      <SmartText value={t.taperingScheme} placeholder={tr('Схема отмены…  /тгкс_отмена')} ariaLabel={tr('Схема отмены')} onChange={(v) => updateSoap((s) => { s.plan.topicalTherapy[i].taperingScheme = v; })} />
    </div>
  );
}

/** Строка системного назначения (редактор, калькулятор изотретиноина). */
export function SystemicRx({ i }: { i: number }) {
  const t = useEnc((s) => s.soap.plan.systemicTherapy[i]);
  if (!t) return null;
  const isIso = findDrug(t.drugName)?.inn === 'isotretinoin';
  return (
    <div className="rx">
      <div className="rx__line">
        <DrugInput list="systemicTherapy" id={t.id} value={t.drugName} route="systemic" />
        <input className="input input--sm mono" value={t.dose} placeholder={tr('Доза')} aria-label={tr('Доза')} onChange={(e) => updateSoap((s) => { s.plan.systemicTherapy[i].dose = e.target.value; })} />
        <button type="button" className="icon-btn" aria-label={tr('Удалить назначение')} onClick={() => updateSoap((s) => { s.plan.systemicTherapy.splice(i, 1); })}><Icon name="trash" size={14} /></button>
      </div>
      <div className="rx__line">
        <input className="input" value={t.regimen} placeholder={tr('Режим приема')} aria-label={tr('Режим')} onChange={(e) => updateSoap((s) => { s.plan.systemicTherapy[i].regimen = e.target.value; })} />
        <input className="input" value={t.mealRelation} placeholder={tr('Связь с едой')} aria-label={tr('Связь с едой')} onChange={(e) => updateSoap((s) => { s.plan.systemicTherapy[i].mealRelation = e.target.value; })} />
      </div>
      <div className="rx__line">
        <SlotPicker value={t.timeOfDaySlot} onChange={(v) => updateSoap((s) => { s.plan.systemicTherapy[i].timeOfDaySlot = v; })} />
        {isIso && (
          <label className="rx__days"><input className="input input--xs mono" type="number" min={0} value={t.dailyDoseMg ?? 0} aria-label={tr('Суточная доза, мг')} onChange={(e) => updateSoap((s) => { s.plan.systemicTherapy[i].dailyDoseMg = Number(e.target.value); })} /> {tr('мг/сут')}</label>
        )}
        <label className="rx__days"><input className="input input--xs mono" type="number" min={1} value={t.durationDays} aria-label={tr('Длительность, дней')} onChange={(e) => updateSoap((s) => { s.plan.systemicTherapy[i].durationDays = Number(e.target.value); })} /> {tr('дн.')}</label>
      </div>
      {isIso && <IsotretinoinCalc dailyDoseMg={t.dailyDoseMg ?? 0} days={t.durationDays} />}
    </div>
  );
}

/** Экстемпоральная пропись (редактор). */
export function ExtemporalRx({ i }: { i: number }) {
  const x = useEnc((s) => s.soap.plan.extemporalPrescriptions[i]);
  if (!x) return null;
  return (
    <div className="rx">
      <div className="rx__line">
        <strong className="rx__title">{x.title}</strong>
        <button type="button" className="icon-btn" aria-label={tr('Удалить пропись')} onClick={() => updateSoap((s) => { s.plan.extemporalPrescriptions.splice(i, 1); })}><Icon name="trash" size={14} /></button>
      </div>
      <div className="rx__comp mono">
        <span>Rp.:</span>
        {x.composition.map((c, j) => (
          <span key={j} className="rx__ing">
            {c.ingredient}
            <input className="input input--xs mono" value={c.amount} aria-label={tr('Количество: {name}', { name: c.ingredient })} onChange={(e) => updateSoap((s) => { s.plan.extemporalPrescriptions[i].composition[j].amount = e.target.value; })} />
          </span>
        ))}
        <span>{x.form}</span>
      </div>
      <div className="rx__line">
        <input className="input" value={x.applicationZone} placeholder={tr('Зона нанесения')} aria-label={tr('Зона нанесения')} onChange={(e) => updateSoap((s) => { s.plan.extemporalPrescriptions[i].applicationZone = e.target.value; })} />
        <SlotPicker value={x.timeOfDaySlot} onChange={(v) => updateSoap((s) => { s.plan.extemporalPrescriptions[i].timeOfDaySlot = v; })} />
        <label className="rx__days"><input className="input input--xs mono" type="number" min={1} value={x.durationDays} aria-label={tr('Длительность, дней')} onChange={(e) => updateSoap((s) => { s.plan.extemporalPrescriptions[i].durationDays = Number(e.target.value); })} /> {tr('дн.')}</label>
      </div>
      <SmartText value={x.sig} placeholder={tr('D.S. — способ применения')} ariaLabel={tr('Сигнатура')} onChange={(v) => updateSoap((s) => { s.plan.extemporalPrescriptions[i].sig = v; })} />
    </div>
  );
}

/** Шаг базового ухода (редактор). */
export function CareRow({ i }: { i: number }) {
  const c = useEnc((s) => s.soap.plan.skincareRoutine[i]);
  if (!c) return null;
  return (
    <div className="rx__line rx__line--care">
      <select className="select" value={c.step} aria-label={tr('Шаг ухода')} onChange={(e) => updateSoap((s) => { s.plan.skincareRoutine[i].step = e.target.value; })}>
        {['Очищение', 'Увлажнение', 'Фотозащита'].map((x) => <option key={x} value={x}>{tr(x)}</option>)}
      </select>
      <input className="input" value={c.productRecommendation} aria-label={tr('Средство')} onChange={(e) => updateSoap((s) => { s.plan.skincareRoutine[i].productRecommendation = e.target.value; })} />
      <SlotPicker value={c.timeOfDaySlot} onChange={(v) => updateSoap((s) => { s.plan.skincareRoutine[i].timeOfDaySlot = v; })} />
      <button type="button" className="icon-btn" aria-label={tr('Удалить шаг')} onClick={() => updateSoap((s) => { s.plan.skincareRoutine.splice(i, 1); })}><Icon name="trash" size={14} /></button>
    </div>
  );
}

export function SectionP() {
  const P = useEnc((s) => s.soap.plan);

  return (
    <section className="soap__section" id="soap-p">
      <div className="soap__marker">P</div>
      <div className="soap__body">
        <DrugDatalists />

        <div className="soap__field">
          <span className="soap__label soap__label--between">
            {tr('Наружная терапия')}
            <button type="button" className="btn btn--ghost btn--xs" onClick={() => updateSoap((s) => { s.plan.topicalTherapy.push({ id: uid('top'), form: 'Крем', drugName: '', applicationZone: '', frequency: '1 раз в сутки', timeOfDaySlot: ['EVENING'], method: 'Тонким слоем', durationDays: 14, taperingScheme: '' }); })}>
              <Icon name="plus" size={14} /> {tr('Назначение')}
            </button>
          </span>
          {P.topicalTherapy.map((t, i) => <TopicalRx key={t.id} i={i} />)}
        </div>

        <div className="soap__field">
          <span className="soap__label soap__label--between">
            {tr('Системная терапия')}
            <button type="button" className="btn btn--ghost btn--xs" onClick={() => updateSoap((s) => { s.plan.systemicTherapy.push({ id: uid('sys'), drugName: '', dose: '', regimen: '1 раз в сутки', mealRelation: 'во время еды', timeOfDaySlot: ['EVENING'], durationDays: 30, dailyDoseMg: 20 }); })}>
              <Icon name="plus" size={14} /> {tr('Назначение')}
            </button>
          </span>
          {P.systemicTherapy.map((t, i) => <SystemicRx key={t.id} i={i} />)}
        </div>

        <div className="soap__field">
          <span className="soap__label soap__label--between">
            {tr('Экстемпоральные прописи')}
            <select
              className="select select--xs"
              value=""
              aria-label={tr('Добавить пропись')}
              onChange={(e) => {
                const t = EXTEMPORAL_TEMPLATES.find((x) => x.key === e.target.value);
                if (t) updateSoap((s) => { s.plan.extemporalPrescriptions.push({ id: uid('ext'), templateKey: t.key, title: t.title, form: t.form, composition: t.composition.map((c) => ({ ...c })), sig: t.sig, applicationZone: '', timeOfDaySlot: [...t.timeOfDaySlot], durationDays: t.durationDays }); });
              }}
            >
              <option value="">{tr('+ Пропись из шаблона…')}</option>
              {EXTEMPORAL_TEMPLATES.map((t) => <option key={t.key} value={t.key}>{t.title}</option>)}
            </select>
          </span>
          {P.extemporalPrescriptions.map((x, i) => <ExtemporalRx key={x.id} i={i} />)}
        </div>

        <div className="soap__field">
          <span className="soap__label soap__label--between">
            {tr('Базовый уход')}
            <button type="button" className="btn btn--ghost btn--xs" onClick={() => updateSoap((s) => { s.plan.skincareRoutine.push({ id: uid('care'), step: 'Фотозащита', productRecommendation: 'SPF 50+', timeOfDaySlot: ['MORNING'] }); })}>
              <Icon name="plus" size={14} /> {tr('Шаг ухода')}
            </button>
          </span>
          {P.skincareRoutine.map((c, i) => <CareRow key={c.id} i={i} />)}
        </div>

        <div className="soap__field">
          <span className="soap__label">{tr('Диагностика и манипуляции')} <span className="soap__hint">{tr('— синхронизируются с корзиной услуг')}</span></span>
          <ServiceSearch />
          <ul className="procs">
            {P.proceduresAndLabs.map((p) => (
              <li key={p.id} className="procs__row">
                <span className="procs__name">{serviceName(p)}</span>
                <Segmented<BillingCategory> size="sm" options={[{ value: 'RENDERED', label: 'Сегодня' }, { value: 'PRESCRIBED', label: 'План' }]} value={p.category} onChange={(v) => setServiceCategory(p.id, v)} />
                <Stepper value={p.quantity} onChange={(v) => setServiceQty(p.id, v)} />
              </li>
            ))}
          </ul>
        </div>

        <div className="soap__grid2">
          <Field label={tr('Контрольный визит через, дней')}>
            <input className="input mono" type="number" min={1} value={P.followUpDays} onChange={(e) => updateSoap((s) => { s.plan.followUpDays = Number(e.target.value); })} />
          </Field>
        </div>
        <div className="soap__field">
          <span className="soap__label">{tr('Общие рекомендации')}</span>
          <SmartText minRows={2} value={P.generalRecommendations} onChange={(v) => updateSoap((s) => { s.plan.generalRecommendations = v; })} placeholder={tr('Режим, ограничения…  /спф_режим')} ariaLabel={tr('Общие рекомендации')} />
        </div>
      </div>
    </section>
  );
}
