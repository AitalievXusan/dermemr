import { useState } from 'react';
import { setPatientFacts, updateSoap, useEnc } from '../state';
import { dateRu } from '../lib/format';
import { COMPLAINTS } from '../components/center/SectionS';
import { Dictation } from '../components/center/Dictation';
import { Icon } from '../components/ui/Icon';
import { Card, Label, Pill, TextField } from './ui';
import type { Patient } from '../types';
import { tr } from '../lib/i18n';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const splitList = (s: string) => s.split(/[,;]/).map((x) => x.trim()).filter(Boolean);

/** Врач уточняет прямо на приёме: аллергии сразу учитываются в проверке назначений, вес — в дозах. */
function PatientFacts() {
  const p = useEnc((s) => s.patient);
  const [text, setText] = useState<string | null>(null); // пока поле в фокусе — как печатает врач
  return (
    <div className="v-vitals">
      <label className="v-field"><Label>{tr('Аллергия на лекарства')}</Label>
        <input
          className="v-input" value={text ?? p.allergies.join(', ')} placeholder={tr('не отмечена')} maxLength={300}
          onFocus={() => setText(p.allergies.join(', '))} onBlur={() => setText(null)}
          onChange={(e) => { setText(e.target.value); setPatientFacts({ allergies: splitList(e.target.value) }); }}
        />
      </label>
      <label className="v-field"><Label>{tr('Фототип')}</Label>
        <select className="v-select" value={p.fitzpatrick} onChange={(e) => setPatientFacts({ fitzpatrick: e.target.value as Patient['fitzpatrick'] })}>
          <option value="">—</option>
          {['I', 'II', 'III', 'IV', 'V', 'VI'].map((x) => <option key={x}>{x}</option>)}
        </select>
      </label>
      <label className="v-field"><Label>{tr('Вес, кг')}</Label>
        <input className="v-input" type="number" min={1} max={300} step="0.1" value={p.weightKg || ''} placeholder="—" onChange={(e) => setPatientFacts({ weightKg: Number(e.target.value) || 0 })} />
      </label>
      {p.sex === 'F' && (
        <label className="v-check"><input type="checkbox" checked={p.isPregnantOrLactating} onChange={(e) => setPatientFacts({ isPregnantOrLactating: e.target.checked })} /> {tr('Беременность / лактация')}</label>
      )}
    </div>
  );
}

/** Шаг 1. Жалобы и анамнез. Справа — коротко о пациенте: прошлый приём, текущее лечение, аллергии. */
export function ComplaintsStep() {
  const S = useEnc((s) => s.soap.subjective);
  const prev = useEnc((s) => s.previousVisit);
  const p = useEnc((s) => s.patient);
  const history = useEnc((s) => s.history);
  const lastIndex = history.find((h) => h.kind === 'visit' && /PASI|SCORAD|EASI|DLQI|GAGS|UAS7/.test(h.note ?? ''));
  const set = (k: 'anamnesisMorbi' | 'anamnesisVitae' | 'previousTherapySummary') => (v: string) => updateSoap((s) => { s.subjective[k] = v; });
  const toggle = (t: string) => updateSoap((s) => {
    const tags = s.subjective.complaintTags;
    s.subjective.complaintTags = tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t];
  });
  const copyPrevious = () => prev && updateSoap((s) => {
    s.subjective.anamnesisVitae = prev.anamnesisVitae;
    s.subjective.previousTherapySummary = prev.previousTherapySummary;
    if (!s.subjective.anamnesisMorbi.trim()) s.subjective.anamnesisMorbi = prev.anamnesisMorbi;
  });

  return (
    <div className="v-grid v-grid--side">
      <Card title={tr('Жалобы')} aside={<span className="v-dict">{tr('диктуйте или пишите')} <Dictation /></span>}>
        <TextField
          label={tr('Жалобы и анамнез заболевания')}
          value={S.anamnesisMorbi}
          onChange={set('anamnesisMorbi')}
          rows={4}
          placeholder={tr('Что беспокоит, с какого времени, после чего усилилось, что помогает…  / — макросы')}
          className="v-field--big"
        />
        <div className="v-pills">
          {COMPLAINTS.map((c) => (
            <Pill key={c} on={S.complaintTags.includes(c)} onClick={() => toggle(c)}>
              {S.complaintTags.includes(c) ? <Icon name="check" size={16} /> : '+'} {cap(tr(c))}
            </Pill>
          ))}
        </div>
        <div className="v-row v-row--wrap">
          <Label>{tr('Зуд по шкале ВАШ')}</Label>
          <input className="v-range" type="range" min={0} max={10} step={1} value={S.itchVasScore} aria-label={tr('Зуд по шкале ВАШ')} onChange={(e) => updateSoap((s) => { s.subjective.itchVasScore = Number(e.target.value); })} />
          <strong className="mono v-range__val">{S.itchVasScore}/10</strong>
          <Pill on={S.sleepDisturbance} onClick={() => updateSoap((s) => { s.subjective.sleepDisturbance = !s.subjective.sleepDisturbance; })}>{tr('Нарушение сна')}</Pill>
        </div>
        <hr className="v-hr" />
        <div className="v-card__head">
          <h2 className="v-card__title">{tr('Анамнез')}</h2>
          {prev && <button type="button" className="v-link" onClick={copyPrevious}><Icon name="copy" size={16} /> {tr('Перенести из прошлого приёма')}</button>}
        </div>
        <div className="v-grid2">
          <TextField label={tr('Анамнез жизни')} value={S.anamnesisVitae} onChange={set('anamnesisVitae')} placeholder={tr('Наследственность, сопутствующие заболевания, провоцирующие факторы…')} />
          <TextField label={tr('Что применял и эффект')} value={S.previousTherapySummary} onChange={set('previousTherapySummary')} placeholder={tr('Препараты, длительность, результат…')} />
        </div>
      </Card>

      <Card title={tr('Коротко о пациенте')} className="v-card--side">
        <dl className="v-facts">
          <dt>{tr('Прошлый приём')}</dt>
          <dd>{prev ? `${dateRu(prev.date)} · ${prev.diagnosis}` : tr('Первичный приём — прошлых визитов нет')}</dd>
          {prev?.previousTherapySummary && (<><dt>{tr('Лечение')}</dt><dd>{prev.previousTherapySummary}</dd></>)}
          {lastIndex && (<><dt>{tr('Последний индекс')}</dt><dd>{lastIndex.note?.split(' · ')[0]} · {dateRu(lastIndex.date)}</dd></>)}
        </dl>
        <hr className="v-hr" />
        <PatientFacts key={p.id} />
        {p.allergies.length > 0 && <div className="v-note v-note--danger"><Icon name="alert" size={16} /> {tr('Аллергия учитывается при всех назначениях.')}</div>}
        {p.isPregnantOrLactating && <div className="v-note v-note--danger"><Icon name="alert" size={16} /> {tr('Беременность / лактация: тератогенные препараты блокируются.')}</div>}
      </Card>
    </div>
  );
}
