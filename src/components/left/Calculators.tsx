import { useState, type ReactElement } from 'react';
import { insertCalculator, useEnc } from '../../state';
import {
  calcEasi, calcUas7, easiSeverity, uas7Severity, type EasiRegion, type EasiRegionInput,
  calcDlqi, calcGags, calcPasi, calcScorad, DLQI_QUESTIONS, dlqiSeverity, GAGS_GRADES, GAGS_ZONES, gagsSeverity,
  PASI_REGION_LABELS, pasiSeverity, scoradSeverity, severityFraction, type PasiRegion, type PasiRegionInput,
} from '../../lib/calculators';
import { Segmented } from '../ui/controls';
import { Icon } from '../ui/Icon';
import type { CalcKey } from '../../types';
import { decimal } from '../../lib/format';
import { tr } from '../../lib/i18n';

/**
 * Баллы начинаются с нуля: готовых значений нет, индекс считается только по тому, что поставил врач.
 * Введённое хранится до закрытия программы — окно можно закрыть, посмотреть пациента и вернуться.
 */
const entered = new Map<string, unknown>();
function useEntered<T>(field: string, initial: T): [T, (fn: (p: T) => T) => void] {
  const key = `${useEnc((s) => s.encounterId)}:${field}`;
  const [v, setV] = useState<T>(() => (entered.get(key) as T | undefined) ?? initial);
  return [v, (fn) => { const n = fn(v); entered.set(key, n); setV(n); }];
}

/** Индекс, который обычно нужен при этом диагнозе. Для остальных — DLQI, он общий. */
const calcFor = (icd: string): CalcKey => (/^L40/.test(icd) ? 'PASI' : /^L20/.test(icd) ? 'SCORAD' : /^L(2[1-5]|30)/.test(icd) ? 'EASI' : /^L70/.test(icd) ? 'GAGS' : /^L50/.test(icd) ? 'UAS7' : icd ? 'DLQI' : 'PASI');

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const AREA_HINT = ['0%', '<10%', '10–29%', '30–49%', '50–69%', '70–89%', '90–100%'];

function Num({ value, max, onChange, label }: { value: number; max: number; onChange: (v: number) => void; label: string }) {
  return (
    <select className="select select--xs mono" value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))}>
      {range(max + 1).map((i) => (
        <option key={i} value={i}>{i}</option>
      ))}
    </select>
  );
}

function Result({ calc, score, max, sev, onInsert, extra }: { calc: CalcKey; score: number; max: number; sev: { label: string; level: 0 | 1 | 2 }; onInsert: () => void; extra?: string }) {
  const bands = { PASI: [10, 20, 72], SCORAD: [25, 50, 103], EASI: [7, 21, 72], GAGS: [18, 30, 52], DLQI: [5, 10, 30], UAS7: [15, 27, 42] }[calc];
  const lo = sev.level === 0 ? 0 : bands[sev.level - 1];
  const hi = bands[sev.level];
  const inserted = useEnc((s) => s.soap.assessment.calculators[calc]?.score) === score; // такой балл уже стоит в диагнозе
  const frac = severityFraction(sev.level, (score - lo) / Math.max(1, hi - lo));
  return (
    <div className="calc__result">
      <div className="calc__score">
        <span className={`calc__value mono sev-${sev.level}`}>
          {calc}: {decimal(Number.isInteger(score) ? score : Number(score.toFixed(1)))}
        </span>
        <span className="calc__label">{tr(sev.label)}{extra ? ` · ${extra}` : ''}</span>
      </div>
      <div className="sevscale" aria-hidden="true">
        <span className="sevscale__tick" style={{ left: `${frac * 100}%` }} />
      </div>
      <div className="calc__foot">
        <span className="muted mono">0–{max}</span>
        {inserted
          ? <span className="calc__done"><Icon name="check" size={16} /> {tr('в диагнозе')}</span>
          : <button type="button" className="btn btn--outline btn--xs" onClick={onInsert}>{tr('Вставить в диагноз')}</button>}
      </div>
    </div>
  );
}

function Pasi() {
  const [v, setV] = useEntered<Record<PasiRegion, PasiRegionInput>>('PASI', {
    h: { E: 0, I: 0, D: 0, A: 0 }, u: { E: 0, I: 0, D: 0, A: 0 }, t: { E: 0, I: 0, D: 0, A: 0 }, l: { E: 0, I: 0, D: 0, A: 0 },
  });
  const [bsa, setBsa] = useEntered('BSA', 0);
  const score = calcPasi(v);
  const sev = pasiSeverity(score);
  const set = (r: PasiRegion, k: keyof PasiRegionInput, n: number) => setV((p) => ({ ...p, [r]: { ...p[r], [k]: n } }));
  return (
    <>
      <table className="calc__table">
        <thead><tr><th /><th title={tr('Эритема')}>E</th><th title={tr('Инфильтрация')}>I</th><th title={tr('Шелушение')}>D</th><th title={tr('Площадь')}>A</th></tr></thead>
        <tbody>
          {(Object.keys(PASI_REGION_LABELS) as PasiRegion[]).map((r) => (
            <tr key={r}>
              <th scope="row">{tr(PASI_REGION_LABELS[r])}</th>
              {(['E', 'I', 'D'] as const).map((k) => (
                <td key={k}><Num value={v[r][k]} max={4} onChange={(n) => set(r, k, n)} label={`${tr(PASI_REGION_LABELS[r])} ${k}`} /></td>
              ))}
              <td><Num value={v[r].A} max={6} onChange={(n) => set(r, 'A', n)} label={`${tr(PASI_REGION_LABELS[r])} ${tr('площадь')} ${AREA_HINT[v[r].A]}`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="calc__legend">{tr('E — эритема, I — инфильтрация, D — шелушение: 0–4. A — площадь: 0–6.')}</p>
      <label className="field field--inline"><span className="field__label">BSA, %</span>
        <input className="input input--xs mono" type="number" min={0} max={100} value={bsa} onChange={(e) => { const n = Number(e.target.value); setBsa(() => n); }} />
      </label>
      <Result calc="PASI" score={score} max={72} sev={sev} extra={bsa ? `BSA ${bsa}%` : undefined} onInsert={() => insertCalculator('PASI', { score, label: sev.label, ...(bsa ? { bsaPercent: bsa } : {}) }, sev.level)} />
    </>
  );
}

const SCORAD_SIGNS = ['Эритема', 'Отек / папулы', 'Мокнутие / корки', 'Экскориации', 'Лихенификация', 'Сухость'];
function Scorad() {
  const vas = useEnc((s) => s.soap.subjective.itchVasScore); // зуд врач уже отметил в жалобах
  const [area, setArea] = useEntered('SCORAD.A', 0);
  const [b, setB] = useEntered('SCORAD.B', [0, 0, 0, 0, 0, 0]);
  const [itch, setItch] = useEntered('SCORAD.itch', vas ?? 0);
  const [sleep, setSleep] = useEntered('SCORAD.sleep', 0);
  const score = calcScorad(area, b, itch, sleep);
  const sev = scoradSeverity(score);
  return (
    <>
      <label className="field field--inline"><span className="field__label">{tr('A · площадь, %')}</span>
        <input className="input input--xs mono" type="number" min={0} max={100} value={area} onChange={(e) => { const n = Number(e.target.value); setArea(() => n); }} />
      </label>
      <div className="calc__grid">
        {SCORAD_SIGNS.map((s, i) => (
          <label key={s} className="calc__cell"><span>{tr(s)}</span>
            <Num value={b[i]} max={3} label={tr(s)} onChange={(n) => setB((p) => p.map((x, j) => (j === i ? n : x)))} />
          </label>
        ))}
      </div>
      <label className="field field--inline"><span className="field__label">{tr('Зуд')} <span className="mono">{itch}</span></span>
        <input type="range" min={0} max={10} value={itch} onChange={(e) => { const n = Number(e.target.value); setItch(() => n); }} />
      </label>
      <label className="field field--inline"><span className="field__label">{tr('Сон')} <span className="mono">{sleep}</span></span>
        <input type="range" min={0} max={10} value={sleep} onChange={(e) => { const n = Number(e.target.value); setSleep(() => n); }} />
      </label>
      <Result calc="SCORAD" score={score} max={103} sev={sev} onInsert={() => insertCalculator('SCORAD', { score, label: sev.label }, sev.level)} />
    </>
  );
}

function Gags() {
  const [g, setG] = useEntered('GAGS', [0, 0, 0, 0, 0, 0]);
  const score = calcGags(g);
  const sev = gagsSeverity(score);
  return (
    <>
      <div className="calc__grid">
        {GAGS_ZONES.map((z, i) => (
          <label key={z.key} className="calc__cell">
            <span>{tr(z.label)} <span className="muted mono">×{z.factor}</span></span>
            <select className="select select--xs" value={g[i]} aria-label={tr(z.label)} onChange={(e) => { const n = Number(e.target.value); setG((p) => p.map((x, j) => (j === i ? n : x))); }}>
              {GAGS_GRADES.map((label, n) => <option key={n} value={n}>{n} · {tr(label)}</option>)}
            </select>
          </label>
        ))}
      </div>
      <Result calc="GAGS" score={score} max={52} sev={sev} onInsert={() => insertCalculator('GAGS', { score, label: sev.label }, sev.level)} />
    </>
  );
}

function Dlqi() {
  const [a, setA] = useEntered('DLQI', Array.from({ length: DLQI_QUESTIONS.length }, () => 0));
  const score = calcDlqi(a);
  const sev = dlqiSeverity(score);
  return (
    <>
      <div className="calc__grid">
        {DLQI_QUESTIONS.map((q, i) => (
          <label key={q} className="calc__cell"><span>{i + 1}. {tr(q)}</span>
            <Num value={a[i]} max={3} label={tr(q)} onChange={(n) => setA((p) => p.map((x, j) => (j === i ? n : x)))} />
          </label>
        ))}
      </div>
      <Result calc="DLQI" score={score} max={30} sev={sev} onInsert={() => insertCalculator('DLQI', { score, label: sev.label }, sev.level)} />
    </>
  );
}

function Easi() {
  const [child, setChild] = useEntered('EASI.child', false);
  const [v, setV] = useEntered<Record<EasiRegion, EasiRegionInput>>('EASI', {
    h: { E: 0, I: 0, Ex: 0, L: 0, A: 0 }, u: { E: 0, I: 0, Ex: 0, L: 0, A: 0 }, t: { E: 0, I: 0, Ex: 0, L: 0, A: 0 }, l: { E: 0, I: 0, Ex: 0, L: 0, A: 0 },
  });
  const score = calcEasi(v, child);
  const sev = easiSeverity(score);
  const set = (r: EasiRegion, k: keyof EasiRegionInput, n: number) => setV((p) => ({ ...p, [r]: { ...p[r], [k]: n } }));
  return (
    <>
      <table className="calc__table">
        <thead><tr><th /><th title={tr('Эритема')}>E</th><th title={tr('Отек / папулы')}>I</th><th title={tr('Экскориации')}>Ex</th><th title={tr('Лихенификация')}>L</th><th title={tr('Площадь')}>A</th></tr></thead>
        <tbody>
          {(Object.keys(PASI_REGION_LABELS) as EasiRegion[]).map((r) => (
            <tr key={r}>
              <th scope="row">{tr(PASI_REGION_LABELS[r])}</th>
              {(['E', 'I', 'Ex', 'L'] as const).map((k) => (
                <td key={k}><Num value={v[r][k]} max={3} onChange={(n) => set(r, k, n)} label={`${tr(PASI_REGION_LABELS[r])} ${k}`} /></td>
              ))}
              <td><Num value={v[r].A} max={6} onChange={(n) => set(r, 'A', n)} label={`${tr(PASI_REGION_LABELS[r])} ${tr('площадь')}`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="calc__legend">{tr('E — эритема, I — отёк и папулы, Ex — экскориации, L — лихенификация: 0–3. A — площадь: 0–6.')}</p>
      <label className="check check--sm">
        <input type="checkbox" checked={child} onChange={(e) => { const on = e.target.checked; setChild(() => on); }} />
        <span className="check__box" aria-hidden="true" />
        <span>{tr('Ребенок 0–7 лет (веса 0.2 / 0.2 / 0.3 / 0.3)')}</span>
      </label>
      <Result calc="EASI" score={score} max={72} sev={sev} onInsert={() => insertCalculator('EASI', { score, label: sev.label }, sev.level)} />
    </>
  );
}

const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
function Uas7() {
  const [d, setD] = useEntered<[number, number][]>('UAS7', DAYS.map(() => [0, 0]));
  const score = calcUas7(d);
  const sev = uas7Severity(score);
  const set = (i: number, k: 0 | 1, n: number) => setD((p) => p.map((x, j) => (j === i ? (k === 0 ? [n, x[1]] : [x[0], n]) : x)) as [number, number][]);
  return (
    <>
      <table className="calc__table">
        <thead><tr><th /><th title={tr('Количество волдырей 0–3')}>{tr('Волдыри')}</th><th title={tr('Интенсивность зуда 0–3')}>{tr('Зуд')}</th></tr></thead>
        <tbody>
          {DAYS.map((day, i) => (
            <tr key={day}>
              <th scope="row">{tr(day)}</th>
              <td><Num value={d[i][0]} max={3} onChange={(n) => set(i, 0, n)} label={`${tr(day)} ${tr('волдыри')}`} /></td>
              <td><Num value={d[i][1]} max={3} onChange={(n) => set(i, 1, n)} label={`${tr(day)} ${tr('зуд')}`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Result calc="UAS7" score={score} max={42} sev={sev} onInsert={() => insertCalculator('UAS7', { score, label: sev.label }, sev.level)} />
    </>
  );
}

const BODY: Record<CalcKey, () => ReactElement> = { PASI: Pasi, SCORAD: Scorad, EASI: Easi, GAGS: Gags, DLQI: Dlqi, UAS7: Uas7 };

/** bare — без своего заголовка (в окне «Индексы тяжести» заголовок уже есть). */
export function Calculators({ bare = false }: { bare?: boolean }) {
  const icd = useEnc((s) => s.soap.assessment.primaryDiagnosis.icd10Code);
  const id = useEnc((s) => s.encounterId);
  const [picked, setTab] = useState<CalcKey | null>(null);
  const tab = picked ?? calcFor(icd);
  const Body = BODY[tab];
  return (
    <section className="panel" aria-label={tr('Клинические калькуляторы')}>
      {!bare && <div className="panel__head"><h2 className="panel__title">{tr('Калькуляторы')}</h2></div>}
      <div className="calc__tabs">
        <Segmented<CalcKey> size="sm" options={(['PASI', 'SCORAD', 'EASI', 'GAGS', 'DLQI', 'UAS7'] as CalcKey[]).map((k) => ({ value: k, label: k }))} value={tab} onChange={setTab} />
      </div>
      <div className="calc"><Body key={id} /></div>
    </section>
  );
}
