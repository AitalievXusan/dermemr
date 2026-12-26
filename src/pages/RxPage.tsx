import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  deleteRxSheet, deleteRxTemplate, fetchPatients, fetchRxHome, fetchRxOf, getRxSheet, saveRxSheet, saveRxTemplate, type PatientBrief,
} from '../lib/api';
import { lastDoctor, rememberDoctor, useDoctors } from '../lib/doctors';
import { dateRu } from '../lib/format';
import { matchGuidelines, pdfUrl, useGuidelines, type Guideline } from '../lib/guidelines';
import { getLang, plural, tr, useLang, useT } from '../lib/i18n';
import { localToday } from '../lib/invoiceDraft';
import { normalizePhone } from '../lib/phone';
import { navigate } from '../lib/router';
import { useStore } from '../lib/store';
import { addMonths, emptyRx, mergeInto, resetRx, rx, rxDirty, rxFromSheet, type RxPatient } from '../lib/rxDraft';
import { ageAt, rxHints } from '../lib/rxHints';
import { searchIcd10 } from '../data/icd10';
import { nosDef } from '../data/nosologies';
import type { NosStage } from '../data/dayHospital';
import { SKIN, rxId, rxNo, rxText, rxWarnings, type RxBrief, type RxDx, type RxHome, type RxLine, type RxNote, type RxTemplate, type RxText } from '../data/rx';
import { edited, editedName, expandHow, expandTerm, hasChip, HOW_SYS, HOW_TOP, parseTyped, TERMS, toggleChip } from '../data/rxText';
import { clinicSet, dxFromIcd, inStandard, QUICK_DX, searchNosologies, searchRx, setKeyFor, standardLine, type DxFound } from '../data/rxSets';
import { COMMON_NOTES, noteFrom, notesFor, notesForDrugs, type NoteDef } from '../data/rxNotes';
import { PatientFields } from '../components/PatientFields';
import { Field } from '../components/ui/controls';
import { GrowText } from '../components/ui/GrowText';
import { Icon } from '../components/ui/Icon';
import { useLateClose } from '../components/ui/lateClose';
import { TopBar } from '../components/ui/TopBar';
import { Pill, Seg } from '../visit/ui';
import { toast } from '../state';

// Быстрые назначения: пациент и диагноз → лекарства одним нажатием из набора клиники или стандарта МЗ → рекомендации → печать.
// Слева — сам лист, каким он будет напечатан; справа — готовые строки по диагнозу.

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const word = (s: string) => norm(s).split(/[\s,(]+/)[0];
const patchLine = (id: string, f: (l: RxLine) => void) => rx.set((s) => { const l = s.lines.find((x) => x.id === id); if (l) f(l); });
const patchNote = (id: string, text: RxText) => rx.set((s) => { const n = s.notes.find((x) => x.id === id); if (n) { n.text = text; } });
const nDrugs = (n: number) => `${n} ${plural(n, 'лекарство', 'лекарства', 'лекарств', 'дори')}`;
const nNotes = (n: number) => `${n} ${plural(n, 'рекомендация', 'рекомендации', 'рекомендаций', 'тавсия')}`;

/** Добавить или убрать готовую строку: повторное нажатие убирает. */
function toggleLine(l: RxLine) {
  rx.set((s) => {
    const has = s.lines.some((x) => x.key === l.key);
    s.lines = has ? s.lines.filter((x) => x.key !== l.key) : [...s.lines, { ...l, id: rxId() }];
  });
}
function toggleNote(d: NoteDef) {
  rx.set((s) => {
    const key = `n:${d.id}`;
    s.notes = s.notes.some((x) => x.key === key) ? s.notes.filter((x) => x.key !== key) : [...s.notes, noteFrom(d, rxId('rn'))];
  });
}

// ---------- диагноз ----------
function DxField() {
  const t = useT();
  const lang = useLang();
  const dx = useStore(rx, (s) => s.dx);
  const date = useStore(rx, (s) => s.date);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const { stay, later } = useLateClose(() => setOpen(false));
  const text = rxText(dx.text, lang);
  const found = useMemo((): DxFound[] => {
    const q = text.trim();
    if (!open || q.length < 2) return [];
    const nos = searchNosologies(q);
    return [...nos, ...searchIcd10(q, 9).filter((e) => !nos.some((x) => x.icd === e.code)).map((e) => ({ ...dxFromIcd(e.code, e.name), label: e.name }))].slice(0, 10);
  }, [open, text]);
  const choose = (x: RxDx) => { rx.set((s) => { s.dx = { icd: x.icd, text: { ...x.text } }; s.stage = undefined; }); setOpen(false); };
  // код остаётся, пока врач уточняет тот же диагноз («Акне, средней тяжести»), и снимается, когда вписан другой
  const type = (v: string) => {
    const keep = !!dx.icd && word(text).length > 2 && norm(v).includes(word(text));
    rx.set((s) => { s.dx = { icd: keep ? dx.icd : '', text: { ru: v } }; if (!keep) s.stage = undefined; });
    stay();
    setOpen(true);
    setHi(0);
  };
  const leave = () => {
    later();
    const same = !dx.icd && text.trim() ? searchNosologies(text).find((x) => [x.text.ru, x.text.uz ?? ''].some((v) => norm(v) === norm(text))) : undefined;
    if (same) choose(same);
  };
  return (
    <div className="rx-dx">
      <div className="rx-dx__row">
        <div
          className="rx-dx__box" onBlur={leave}
          onKeyDown={(e) => {
            if (!found.length) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hi + 1) % found.length); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hi + found.length - 1) % found.length); }
            if (e.key === 'Enter') { e.preventDefault(); choose(found[hi]); }
            if (e.key === 'Escape') setOpen(false);
          }}
        >
          <Field label={t('Диагноз')}><GrowText label={t('Диагноз')} value={text} placeholder={t('Название или код МКБ-10')} onChange={type} /></Field>
          {dx.icd && <span className="rx-dx__code mono">{dx.icd}</span>}
          {found.length > 0 && (
            <ul className="inv-sugg" id="rx-dx-list" role="listbox">
              {found.map((x, i) => (
                <li key={`${x.icd}-${x.text.ru}`} role="option" aria-selected={i === hi} className={i === hi ? 'is-hi' : ''} onMouseDown={(e) => { e.preventDefault(); choose(x); }} onMouseEnter={() => setHi(i)}>
                  <span>{x.label ?? rxText(x.text, lang)}</span><span className="muted mono">{x.icd}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Field label={t('Дата листа')}><input className="input" type="date" value={date} onChange={(e) => e.target.value && rx.set((s) => { s.date = e.target.value; })} /></Field>
      </div>
      <div className="v-pills rx-dx__quick">
        {QUICK_DX.map((x) => <Pill key={x.icd} on={dx.icd === x.icd} onClick={() => choose(x)}>{rxText(x.short ?? x.text, lang)}</Pill>)}
      </div>
    </div>
  );
}

// ---------- строка лекарства ----------
type Part = 'how' | 'term';
const focusOn = (id: string, part: Part) => document.querySelector<HTMLTextAreaElement>(`[data-rx="${id}"] .rx-line__${part} textarea`)?.focus();

function LineRow({ l, i, outside, hints }: { l: RxLine; i: number; outside: boolean; hints: ReturnType<typeof rxHints> }) {
  const t = useT();
  const lang = useLang();
  const [part, setPart] = useState<Part | null>(null);
  const how = rxText(l.how, lang);
  const term = rxText(l.term, lang);
  const chips = l.top || SKIN.test(l.name.ru) ? HOW_TOP : HOW_SYS;
  const setName = (v: string) => patchLine(l.id, (x) => {
    // вписан другой препарат — строка больше не связана с готовой
    if (x.key && word(v) !== word(rxText(x.name, lang)) && !word(rxText(x.name, lang)).startsWith(word(v) || '—')) delete x.key;
    x.name = editedName(v, lang);
  });
  const setHow = (v: string) => patchLine(l.id, (x) => { x.how = edited(v, lang); });
  const setTerm = (v: string) => patchLine(l.id, (x) => { x.term = edited(v, lang); });
  const leave = (p: Part) => {
    setPart(null);
    if (p === 'how') { const v = expandHow(how, lang); if (v !== how) setHow(v); }
    else { const v = expandTerm(term, lang); if (v !== term) setTerm(v); }
  };
  const next = (e: React.KeyboardEvent, go: () => void) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  const name = rxText(l.name, lang);
  return (
    <li className="rx-line" data-rx={l.id}>
      <span className="rx-line__n mono">{i + 1}</span>
      <div className="rx-line__name" onKeyDown={(e) => next(e, () => focusOn(l.id, 'how'))}>
        <span className="rx-cap">{t('Препарат')}</span>
        <GrowText label={t('Препарат')} value={name} placeholder={t('Название препарата')} onChange={setName} />
      </div>
      <div className={`rx-line__how${how.trim() ? '' : ' is-missing'}`} onFocus={() => setPart('how')} onBlur={() => leave('how')} onKeyDown={(e) => next(e, () => focusOn(l.id, 'term'))}>
        <span className="rx-cap">{t('Как применять')}</span>
        <GrowText label={`${t('Как применять')}: ${name}`} value={how} placeholder={t('1 таб. 2 раза в день после еды')} onChange={setHow} />
      </div>
      <div className="rx-line__term" onFocus={() => setPart('term')} onBlur={() => leave('term')} onKeyDown={(e) => next(e, () => document.querySelector<HTMLInputElement>('.rx-add input')?.focus())}>
        <span className="rx-cap">{t('Срок')}</span>
        <GrowText label={`${t('Срок')}: ${name}`} value={term} placeholder={t('10 дней')} onChange={setTerm} />
      </div>
      <button type="button" className="inv-line__x rx-line__x" title={t('Убрать')} aria-label={`${t('Убрать')}: ${name}`} onClick={() => rx.set((s) => { s.lines = s.lines.filter((x) => x.id !== l.id); })}><Icon name="x" size={16} /></button>
      {part && (
        <div className="rx-chips">
          <div className="rx-chips__box" ref={(el) => el?.scrollIntoView({ block: 'nearest' })} role="group" aria-label={t(part === 'how' ? 'Как применять' : 'Срок')}>
            {part === 'how'
              ? chips.map((c) => <button key={c.ru} type="button" tabIndex={-1} className={hasChip(how, c, lang) ? 'is-on' : ''} onMouseDown={(e) => { e.preventDefault(); setHow(toggleChip(how, c, lang)); }}>{c[lang]}</button>)
              : TERMS.map((x) => { const v = rxText(x, lang); return <button key={x.ru} type="button" tabIndex={-1} className={term === v ? 'is-on' : ''} onMouseDown={(e) => { e.preventDefault(); setTerm(term === v ? '' : v); }}>{v}</button>; })}
          </div>
        </div>
      )}
      {(outside || hints.length > 0) && (
        <div className="rx-line__hints">
          {outside && <span className="dh-std dh-std--out">{t('нет в стандарте')}</span>}
          {hints.map((h) => <span key={h.ru} className={`rx-hint rx-hint--${h.level}`}>{h.level !== 'info' && <Icon name="alert" size={15} />}{lang === 'uz' ? (h.uz === h.ru ? tr(h.ru) : h.uz) : h.ru}</span>)}
        </div>
      )}
    </li>
  );
}

// ---------- поле с подсказками: препарат или рекомендация ----------
function AddBox<T>({ placeholder, label, search, view, onPick, onText, best }: {
  placeholder: string; label: string; search: (q: string) => T[]; view: (x: T) => { title: string; sub?: string }; onPick: (x: T) => void; onText: (q: string) => void;
  /** Подходит ли первая подсказка для Enter; иначе Enter добавляет написанное. */
  best: (x: T, q: string) => boolean;
}) {
  const t = useT();
  const [q, setQ] = useState('');
  const [hi, setHi] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const { stay, later } = useLateClose(() => setOpen(false));
  const box = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  const showing = open && q.trim().length > 1;
  // у нижнего края экрана список открывается вверх
  useLayoutEffect(() => {
    if (!showing || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - (window.innerWidth <= 1240 ? 64 : 0);
    setUp(below < 300 && r.top - 60 > below);
  }, [showing]);
  const found = open ? search(q) : [];
  const at = hi ?? (found.length && best(found[0], q) ? 0 : found.length);
  const done = () => { setQ(''); setHi(null); setOpen(false); };
  const commit = (i: number) => { if (!q.trim()) return; if (i < found.length) onPick(found[i]); else onText(q.trim()); done(); };
  return (
    <div className="rx-add" ref={box}>
      <Icon name="plus" size={18} />
      <input
        className="input" value={q} placeholder={placeholder} aria-label={label} autoComplete="off" role="combobox" aria-expanded={found.length > 0}
        onChange={(e) => { setQ(e.target.value); setHi(null); stay(); setOpen(true); }}
        onFocus={() => { stay(); setOpen(true); }} onBlur={later}
        onKeyDown={(e) => {
          const n = found.length + 1; // последний пункт — «как написано»
          if (e.key === 'Enter') { e.preventDefault(); commit(at); }
          if (e.key === 'Escape') done();
          if (e.key === 'ArrowDown' && q.trim()) { e.preventDefault(); setHi((at + 1) % n); }
          if (e.key === 'ArrowUp' && q.trim()) { e.preventDefault(); setHi((at + n - 1) % n); }
        }}
      />
      {showing && (
        <ul className={`inv-sugg rx-sugg${up ? ' is-up' : ''}`} role="listbox">
          {found.map((x, i) => {
            const v = view(x);
            return (
              <li key={i} role="option" aria-selected={i === at} className={i === at ? 'is-hi' : ''} onMouseDown={(e) => { e.preventDefault(); commit(i); }} onMouseEnter={() => setHi(i)}>
                <span>{v.title}</span>{v.sub && <span className="muted">{v.sub}</span>}
              </li>
            );
          })}
          <li role="option" aria-selected={at === found.length} className={at === found.length ? 'is-hi' : ''} onMouseDown={(e) => { e.preventDefault(); commit(found.length); }} onMouseEnter={() => setHi(found.length)}>
            <span>{t('Добавить как написано: «{q}»', { q: q.trim() })}</span>
          </li>
        </ul>
      )}
    </div>
  );
}

// ---------- готовые строки ----------
function PickRow({ on, onClick, title, sub, tag, href, page }: { on: boolean; onClick: () => void; title: string; sub?: string; tag?: ReactNode; href?: string; page?: number }) {
  const t = useT();
  return (
    <li className="rx-pick">
      <button type="button" className={`inv-row rx-pick__btn${on ? ' is-on' : ''}`} aria-pressed={on} onClick={onClick}>
        <span className="inv-row__box" aria-hidden="true">{on && <Icon name="check" size={13} />}</span>
        <span className="rx-pick__text"><span>{title}</span>{sub && <small>{sub}</small>}{tag}</span>
      </button>
      {href && <a className="rx-pick__src" href={href} target="_blank" rel="noreferrer" title={t('Открыть протокол МЗ РУз')}>{t('стр. {n}', { n: page ?? 1 })}</a>}
    </li>
  );
}

const lineSub = (l: RxLine, lang: 'ru' | 'uz') => [rxText(l.how, lang), rxText(l.term, lang)].filter(Boolean).join(' · ');

function StandardList({ guides, keys }: { guides: Guideline[]; keys: Set<string> }) {
  const t = useT();
  const lang = useLang();
  const [q, setQ] = useState('');
  const [grp, setGrp] = useState<'topical' | 'systemic' | ''>('');
  const [pick, setPick] = useState(0);
  const g = guides[Math.min(pick, guides.length - 1)];
  const s = norm(q);
  const list = g.drugs.filter((d) => d.g !== 'procedure' && (!grp || d.g === grp) && (!s || norm(d.n).includes(s) || norm(d.d).includes(s)));
  return (
    <>
      {guides.length > 1 && <div className="v-pills">{guides.map((x, i) => <Pill key={x.id} on={x.id === g.id} onClick={() => setPick(i)}>{x.title}</Pill>)}</div>}
      <div className="rx-std__find">
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Найти в стандарте…')} aria-label={t('Найти в стандарте…')} />
        <Seg value={grp} onChange={(v) => setGrp(grp === v ? '' : v)} options={[{ value: 'topical', label: 'Наружно' }, { value: 'systemic', label: 'Внутрь' }]} className="v-seg--xs" label="Группа препаратов" />
      </div>
      <ul className="rx-picks">
        {list.map((d) => {
          const l = standardLine(g, d);
          return <PickRow key={l.key} on={keys.has(l.key!)} onClick={() => toggleLine(l)} title={rxText(l.name, lang)} sub={d.bad ? t('дозировка — в первоисточнике') : d.d || d.dd} href={pdfUrl(g.std.file, d.p)} page={d.p} />;
        })}
        {!list.length && <li className="muted">{t('Ничего не найдено')}</li>}
      </ul>
      <p className="muted rx-foot">{t('В лист переносятся название, кратность и срок. Дозу впишите по стандарту.')}</p>
    </>
  );
}

const STAGES: Record<NosStage, string> = { prog: 'Прогрессирующая', stat: 'Ремиссия', regr: 'Регрессирующая' };

function Picker({ guides, templates, age, onApply, onDelete }: { guides: Guideline[]; templates: RxTemplate[]; age: number | null; onApply: (x: RxTemplate) => void; onDelete: (x: RxTemplate) => void }) {
  const t = useT();
  const lang = useLang();
  const d = useStore(rx, (s) => s);
  const [tab, setTab] = useState<'set' | 'std'>('set');
  const [all, setAll] = useState(false);
  const icd = d.dx.icd;
  const key = setKeyFor(icd);
  const def = nosDef(key);
  const set = useMemo(() => clinicSet(key, { age, sex: d.patient.sex, icd, stage: d.stage, today: d.date }), [key, age, d.patient.sex, icd, d.stage, d.date]);
  const dxNotes = useMemo(() => notesFor(icd), [icd]);
  const drugNotes = notesForDrugs(d.lines.map((l) => l.name.ru));
  const keys = new Set(d.lines.map((l) => l.key ?? ''));
  const nkeys = new Set(d.notes.map((n) => n.key ?? ''));
  useEffect(() => setTab('set'), [icd]);

  const head = icd.slice(0, 3);
  const mine = [...templates].sort((a, b) => Number(!!head && b.dx.icd.startsWith(head)) - Number(!!head && a.dx.icd.startsWith(head)));
  const shown = all ? mine : head && mine.some((x) => x.dx.icd.startsWith(head)) ? mine.filter((x) => x.dx.icd.startsWith(head)) : mine.slice(0, 5);

  const restL = set.filter((l) => !keys.has(l.key!));
  const restN = [...dxNotes, ...drugNotes].filter((n) => !nkeys.has(`n:${n.id}`));
  const fill = () => rx.set((s) => {
    s.lines.push(...restL.map((l) => ({ ...l, id: rxId() })));
    s.notes.push(...restN.map((n) => noteFrom(n, rxId('rn'))));
  });
  const allGuides = useGuidelines();
  const noteRow = (n: NoteDef) => {
    const g = n.src ? allGuides?.find((x) => x.id === n.src![0]) : undefined;
    return <PickRow key={n.id} on={nkeys.has(`n:${n.id}`)} onClick={() => toggleNote(n)} title={n[lang]} {...(g?.kp && n.src ? { href: pdfUrl(g.kp.file, n.src[1]), page: n.src[1] } : {})} />;
  };

  return (
    <section className="panel inv-block rx-picker">
      {templates.length > 0 && (
        <div className="rx-tpls">
          <h2 className="inv-h">{t('Мои шаблоны')}</h2>
          <ul className="inv-recent">
            {shown.map((x) => (
              <li key={x.id}>
                <button type="button" className="inv-recent__open" onClick={() => onApply(x)}>
                  <span className="inv-recent__fio rx-tpls__name">{x.name}</span>
                  <span className="muted">{[x.lines.length && nDrugs(x.lines.length), x.notes.length && nNotes(x.notes.length)].filter(Boolean).join(' · ')}</span>
                </button>
                <button type="button" className="inv-line__x" title={t('Удалить')} aria-label={`${t('Удалить')}: ${x.name}`} onClick={() => onDelete(x)}><Icon name="trash" size={15} /></button>
              </li>
            ))}
          </ul>
          {shown.length < mine.length && <button type="button" className="v-link" onClick={() => setAll(true)}>{t('Все шаблоны: {n}', { n: mine.length })}</button>}
        </div>
      )}
      {!icd && <p className="muted rx-empty">{t('Выберите диагноз — здесь появятся лекарства из листов клиники, стандарт МЗ и рекомендации.')}</p>}
      {icd && guides.length > 0 && (
        <Seg value={tab} onChange={setTab} options={[{ value: 'set', label: 'Готовый набор' }, { value: 'std', label: 'Стандарт МЗ РУз' }]} label="Источник назначений" className="rx-tabs" />
      )}
      {icd && tab === 'std' && guides.length > 0 && <StandardList key={icd} guides={guides} keys={keys} />}
      {icd && (tab === 'set' || !guides.length) && (
        <>
          {(restL.length > 0 || restN.length > 0) && (
            <button type="button" className="v-btn v-btn--line v-btn--block" onClick={fill}>
              <Icon name="plus" size={18} /> {t('Добавить всё: {x}', { x: [restL.length && nDrugs(restL.length), restN.length && nNotes(restN.length)].filter(Boolean).join(', ') })}
            </button>
          )}
          <div className="rx-scroll">
            {def.stages && set.length > 0 && (
              <div className="rx-stage">
                <span className="v-label">{t('Стадия')}</span>
                <Seg value={d.stage ?? 'prog'} onChange={(v) => rx.set((s) => { s.stage = v; })} options={def.stages.map((v) => ({ value: v, label: STAGES[v] }))} className="v-seg--xs" label="Стадия" />
              </div>
            )}
            {set.length > 0 ? (
              <>
                <h3 className="rx-h3">{t('Лекарства из листов клиники')}</h3>
                <ul className="rx-picks">
                  {set.map((l) => (
                    <PickRow
                      key={l.key} on={keys.has(l.key!)} onClick={() => toggleLine(l)} title={rxText(l.name, lang)} sub={lineSub(l, lang)}
                      tag={inStandard(guides, icd, l) === false ? <span className="dh-std dh-std--out">{t('нет в стандарте')}</span> : undefined}
                    />
                  ))}
                </ul>
                {age === null && <p className="muted rx-foot">{t('Дата рождения не указана — показаны взрослые дозы.')}</p>}
              </>
            ) : (
              <p className="muted rx-empty">{guides.length ? t('Набора клиники для этого диагноза нет. Откройте стандарт МЗ или впишите препарат сами.') : t('Для этого диагноза нет ни набора клиники, ни стандарта МЗ. Впишите препараты сами и сохраните как шаблон.')}</p>
            )}
            <h3 className="rx-h3">{t('Рекомендации')}</h3>
            <ul className="rx-picks rx-notes-list">{[...dxNotes, ...drugNotes, ...COMMON_NOTES].map(noteRow)}</ul>
          </div>
        </>
      )}
    </section>
  );
}

// ---------- контрольный приём ----------
const NEXT: { label: string; days: number; months: number }[] = [
  { label: '1 неделя', days: 7, months: 0 }, { label: '2 недели', days: 14, months: 0 }, { label: '1 месяц', days: 0, months: 1 }, { label: '2 месяца', days: 0, months: 2 }, { label: '3 месяца', days: 0, months: 3 },
];
const WEEK = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const weekday = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return WEEK[new Date(y, m - 1, d).getDay()]; };

export function RxPage({ id }: { id: string | null }) {
  const t = useT();
  const lang = useLang();
  const d = useStore(rx, (s) => s);
  const doctors = useDoctors();
  const allGuides = useGuidelines();
  const [home, setHome] = useState<RxHome>({ sheets: [], templates: [], own: [] });
  const [patients, setPatients] = useState<PatientBrief[]>([]);
  const [past, setPast] = useState<RxBrief[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const focusNew = useRef<string | null>(null);

  useEffect(() => {
    // вчерашний пустой лист — сегодняшним числом
    if (!rxDirty() && !rx.get().id) rx.set((s) => { s.date = localToday(); });
    fetchRxHome().then(setHome).catch((e) => toast(`${t('Не удалось загрузить листы')}: ${(e as Error).message}`, 'danger'));
    fetchPatients().then(setPatients).catch(() => { /* данные пациента можно ввести вручную */ });
    if (!rx.get().doctorId) void lastDoctor().then((x) => { if (x && !rx.get().doctorId) rx.set((s) => { s.doctorId = x.id; }); });
  }, []);

  // Раздел в меню после выписанного листа начинает новый: прежний нельзя случайно переписать на другого пациента
  useEffect(() => {
    if (!id) { if (rx.get().id) resetRx(); return; }
    if (rx.get().id === id) return;
    getRxSheet(id).then((x) => resetRx(rxFromSheet(x))).catch((e) => { toast(`${t('Не удалось открыть лист')}: ${(e as Error).message}`, 'danger'); navigate('/rx'); });
  }, [id]);

  useEffect(() => {
    let live = true;
    setPast([]);
    if (d.patient.id) fetchRxOf(d.patient.id).then((x) => { if (live) setPast(x.filter((s) => s.id !== rx.get().id)); }).catch(() => { /* подсказка о прошлом листе необязательна */ });
    return () => { live = false; };
  }, [d.patient.id]);

  // сразу, а не в следующем кадре: врач уже печатает «как применять»
  useLayoutEffect(() => {
    if (!focusNew.current) return;
    focusOn(focusNew.current, 'how');
    focusNew.current = null;
  });

  const age = ageAt(d.patient.birthDate, d.date);
  const guides = useMemo(() => (allGuides && d.dx.icd ? matchGuidelines(allGuides, d.dx.icd) : []), [allGuides, d.dx.icd]);
  const doctor = doctors.find((x) => x.id === d.doctorId);
  const empty = !d.lines.length && !d.notes.length;
  const noHow = d.lines.filter((l) => !l.how.ru.trim()).length;
  const warnings = rxWarnings(d.lines, lang);
  const ready = !!doctor && !empty && !busy;

  const patchPatient = (p: Partial<RxPatient>) => rx.set((s) => {
    s.patient = { ...s.patient, ...p };
    if ('id' in p && !p.id) { delete s.patient.allergies; delete s.patient.pregnant; } // имя вписывают заново — данные прежней карты не подходят
  });
  const addLine = (l: Omit<RxLine, 'id'>) => {
    const x: RxLine = { ...l, id: rxId() };
    rx.set((s) => { s.lines.push(x); });
    if (!x.how.ru || x.how.ru === 'наружно') focusNew.current = x.id;
  };
  const body = () => ({
    date: d.date, patient: { ...d.patient, phone: normalizePhone(d.patient.phone) }, doctor: { id: doctor!.id, name: doctor!.name, title: doctor!.title, titleUz: doctor!.titleUz },
    dx: d.dx, lines: d.lines.filter((l) => l.name.ru.trim() || l.how.ru.trim()), notes: d.notes.filter((n) => n.text.ru.trim()), next: d.next,
  });
  const issue = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      const s = await saveRxSheet(d.id, body());
      rx.set((x) => { x.id = s.id; x.number = s.number; });
      navigate(`/rx/${s.id}/print/${getLang()}`);
    } catch (e) {
      toast(`${t('Лист не сохранён')}: ${(e as Error).message}`, 'danger');
      setBusy(false);
    }
  };
  const startNew = () => {
    if (rxDirty() && !window.confirm(t('Очистить и начать новый лист?'))) return;
    resetRx(emptyRx(d.doctorId));
    navigate('/rx');
  };
  const said = (x: { lines: number; notes: number }) => toast(x.lines || x.notes ? t('Добавлено: {x}', { x: [x.lines && nDrugs(x.lines), x.notes && nNotes(x.notes)].filter(Boolean).join(', ') }) : t('Всё это уже есть в листе'), 'success');
  const reuse = async (b: RxBrief) => {
    try {
      said(mergeInto(await getRxSheet(b.id)));
      document.querySelector('.rx-page')?.scrollIntoView({ block: 'start' });
    } catch (e) {
      toast(`${t('Не удалось открыть лист')}: ${(e as Error).message}`, 'danger');
    }
  };
  const remove = async (x: RxBrief) => {
    if (!window.confirm(t('Удалить лист № {n}?', { n: rxNo(x.number) }))) return;
    try {
      await deleteRxSheet(x.id);
      setHome((h) => ({ ...h, sheets: h.sheets.filter((y) => y.id !== x.id) }));
      if (rx.get().id === x.id) { resetRx(); navigate('/rx'); }
    } catch (e) {
      toast(`${t('Не удалось удалить')}: ${(e as Error).message}`, 'danger');
    }
  };
  const saveTemplate = async () => {
    const name = (naming ?? '').trim();
    if (!name) return;
    try {
      const x = await saveRxTemplate({ name, dx: d.dx, lines: d.lines, notes: d.notes });
      setHome((h) => ({ ...h, templates: [x, ...h.templates.filter((y) => y.id !== x.id)] }));
      setNaming(null);
      toast(t('Шаблон «{name}» сохранён', { name }), 'success');
    } catch (e) {
      toast(`${t('Не удалось сохранить')}: ${(e as Error).message}`, 'danger');
    }
  };
  const dropTemplate = async (x: RxTemplate) => {
    if (!window.confirm(t('Удалить шаблон «{name}»?', { name: x.name }))) return;
    try {
      await deleteRxTemplate(x.id);
      setHome((h) => ({ ...h, templates: h.templates.filter((y) => y.id !== x.id) }));
    } catch (e) {
      toast(`${t('Не удалось удалить')}: ${(e as Error).message}`, 'danger');
    }
  };
  const noteList = useMemo(() => [...notesFor(d.dx.icd), ...COMMON_NOTES], [d.dx.icd]);
  const last = past[0];
  const why = !doctor ? t('Выберите врача') : empty ? t('Добавьте лекарства или рекомендации') : noHow ? t('Не написано, как применять: {n}', { n: noHow }) : '';

  return (
    <div className="page">
      <TopBar title={t('Быстрые назначения')} />
      <div className="page__body inv-page rx-page">
        <div className="inv-top">
          <h1 className="q-title">{d.number ? t('Лист назначений № {n}', { n: rxNo(d.number) }) : t('Быстрые назначения')}</h1>
          <div className="inv-top__btns">
            <button type="button" className="v-btn v-btn--line" onClick={startNew}><Icon name="plus" size={18} /> {t('Новый лист')}</button>
          </div>
        </div>
        <div className="rx-grid">
          <section className="panel inv-block rx-who">
            <PatientFields value={d.patient} patients={patients} onChange={patchPatient} onPick={(x) => patchPatient({ ...(x.allergies ? { allergies: x.allergies } : {}), ...(x.pregnant ? { pregnant: true } : {}) })}>
              <div className="rx-doctor">
                <Field label={doctor?.title ? `${t('Врач')} (${(lang === 'uz' && doctor.titleUz) || doctor.title})` : t('Врач')}>
                  <select className={`input${doctor ? '' : ' is-missing'}`} value={doctor?.id ?? ''} onChange={(e) => { const v = e.target.value; rx.set((s) => { s.doctorId = v; }); rememberDoctor(v); }}>
                    <option value="" disabled>{t('Выберите врача')}</option>
                    {doctors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </Field>
              </div>
            </PatientFields>
            {(d.patient.allergies || d.patient.pregnant) && (
              <div className="rx-alerts">
                {d.patient.allergies && <span className="v-alert"><Icon name="alert" size={16} /> {t('Аллергия')}: {d.patient.allergies.join(', ')}</span>}
                {d.patient.pregnant && <span className="v-alert v-alert--warn"><Icon name="alert" size={16} /> {t('Беременность / лактация')}</span>}
              </div>
            )}
            {last && (
              <p className="rx-past">
                <span>{t('Прошлый лист')}: {dateRu(last.date)}{last.dx.text.ru && `, ${rxText(last.dx.text, lang)}`}, {nDrugs(last.lines)}</span>
                <button type="button" className="v-link" onClick={() => void reuse(last)}>{t('Взять за основу')}</button>
              </p>
            )}
            <DxField />
          </section>

          <aside className="rx-side">
            <section className="panel inv-block rx-go">
              <button type="button" className="v-btn v-btn--ink v-btn--lg v-btn--block" disabled={!ready} onClick={() => void issue()}>
                <Icon name="printer" size={18} /> {busy ? t('Сохраняю…') : t('Открыть лист для печати')}
              </button>
              <p className={`rx-go__why${!doctor && !empty ? ' danger' : ' muted'}`}>{why || `${[d.lines.length && nDrugs(d.lines.length), d.notes.length && nNotes(d.notes.length)].filter(Boolean).join(', ')}`}</p>
            </section>
            <Picker guides={guides} templates={home.templates} age={age} onApply={(x) => said(mergeInto(x))} onDelete={(x) => void dropTemplate(x)} />
          </aside>

          <section className="panel inv-block rx-drugs">
            <div className="rx-head">
              <h2 className="inv-h">{t('Лекарства')}</h2>
              {!empty && naming === null && <button type="button" className="v-btn v-btn--soft v-btn--sm" onClick={() => setNaming(rxText(d.dx.text, lang))}><Icon name="bookmark" size={16} /> {t('Сохранить как шаблон')}</button>}
              {naming !== null && (
                <form className="rx-name" onSubmit={(e) => { e.preventDefault(); void saveTemplate(); }}>
                  <input className="input" autoFocus value={naming} placeholder={t('Название шаблона')} aria-label={t('Название шаблона')} onChange={(e) => setNaming(e.target.value)} />
                  <button type="submit" className="v-btn v-btn--ink v-btn--sm" disabled={!naming.trim()}>{t('Сохранить')}</button>
                  <button type="button" className="v-btn v-btn--line v-btn--sm" onClick={() => setNaming(null)}>{t('Отмена')}</button>
                </form>
              )}
            </div>
            {d.lines.length > 0 && (
              <>
                <div className="rx-cols" aria-hidden="true"><span>№</span><span>{t('Препарат')}</span><span>{t('Как применять')}</span><span>{t('Срок')}</span><span /></div>
                <ul className="rx-lines">
                  {d.lines.map((l, i) => <LineRow key={l.id} l={l} i={i} outside={inStandard(guides, d.dx.icd, l) === false} hints={rxHints(d.lines, i, d.patient, age)} />)}
                </ul>
              </>
            )}
            <AddBox<RxLine>
              placeholder={t('Препарат или строка целиком: Цинк 1 таб 2 р/д 1 мес')} label={t('Добавить препарат')}
              search={(q) => searchRx(q, home.own, guides.length ? guides : allGuides, d.date)}
              view={(l) => ({ title: rxText(l.name, lang), sub: lineSub(l, lang) })}
              best={(l, q) => norm(rxText(l.name, lang)).startsWith(norm(q))}
              onPick={({ id: _id, ...l }) => addLine(l)}
              onText={(q) => { const x = parseTyped(q, lang); addLine(x); }}
            />
            {warnings.map((w) => <p key={w} className="v-note v-note--warn rx-warn"><Icon name="alert" size={16} /> <span><b>{t('Напечатается под таблицей')}:</b> {w}</span></p>)}
          </section>

          <section className="panel inv-block rx-notes">
            <h2 className="inv-h">{t('Рекомендации')}</h2>
            {d.notes.length > 0 && (
              <ul className="rx-lines">
                {d.notes.map((n: RxNote, i) => (
                  <li key={n.id} className="rx-note">
                    <span className="rx-line__n mono">{i + 1}</span>
                    <GrowText label={`${t('Рекомендации')} ${i + 1}`} value={rxText(n.text, lang)} onChange={(v) => patchNote(n.id, { ru: v })} />
                    <button type="button" className="inv-line__x rx-line__x" title={t('Убрать')} aria-label={`${t('Убрать')}: ${rxText(n.text, lang)}`} onClick={() => rx.set((s) => { s.notes = s.notes.filter((x) => x.id !== n.id); })}><Icon name="x" size={16} /></button>
                  </li>
                ))}
              </ul>
            )}
            <AddBox<NoteDef>
              placeholder={t('Своя рекомендация')} label={t('Добавить рекомендацию')}
              search={(q) => (norm(q).length < 2 ? [] : noteList.filter((n) => norm(n[lang]).includes(norm(q)) && !d.notes.some((x) => x.key === `n:${n.id}`)).slice(0, 5))}
              view={(n) => ({ title: n[lang] })} best={() => false}
              onPick={toggleNote}
              onText={(q) => rx.set((s) => { s.notes.push({ id: rxId('rn'), text: { ru: q } }); })}
            />
            <div className="rx-next">
              <Field label={t('Контрольный приём')}><input className="input" type="date" value={d.next} min={d.date} onChange={(e) => rx.set((s) => { s.next = e.target.value; })} /></Field>
              <div className="v-pills">
                {NEXT.map((x) => { const v = addMonths(d.date, x.days, x.months); return <Pill key={x.label} on={d.next === v} onClick={() => rx.set((s) => { s.next = s.next === v ? '' : v; })}>{x.label}</Pill>; })}
              </div>
              {d.next && <span className={weekday(d.next) === 'воскресенье' ? 'rx-hint rx-hint--warn' : 'muted'}>{t(weekday(d.next))}</span>}
            </div>
          </section>

          {home.sheets.length > 0 && (
            <section className="panel inv-block rx-recent">
              <h2 className="inv-h">{t('Последние листы')}</h2>
              <ul>
                {home.sheets.slice(0, 15).map((x) => (
                  <li key={x.id}>
                    <button type="button" className="rx-recent__open" onClick={() => navigate(`/rx/${x.id}/print/${getLang()}`)}>
                      <span className="mono">№ {rxNo(x.number)}</span>
                      <span className="rx-recent__fio">{x.fio || t('Без имени')}</span>
                      <span className="muted">{[rxText(x.dx.text, lang), dateRu(x.date)].filter(Boolean).join(' · ')}</span>
                    </button>
                    <button type="button" className="v-link" onClick={() => void reuse(x)}>{t('Взять за основу')}</button>
                    <button type="button" className="inv-line__x" title={t('Удалить')} aria-label={`${t('Удалить')}: № ${rxNo(x.number)}`} onClick={() => void remove(x)}><Icon name="trash" size={15} /></button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="inv-bar rx-bar">
          <span>{why || nDrugs(d.lines.length)}</span>
          <button type="button" className="v-btn v-btn--ink" disabled={!ready} onClick={() => void issue()}><Icon name="printer" size={18} /> {t('Открыть лист для печати')}</button>
        </div>
      </div>
    </div>
  );
}
