import type { ReactNode } from 'react';
import type { EncounterState, Projection } from '../../types';
import { formatAge } from '../../lib/calculators';
import { dateRu, timeHHMM } from '../../lib/format';
import { qrSvg } from '../../lib/qr';
import { groupByTimeOfDay, memoFor, plainDiagnosis, rxDrugs, testsToDo, type DayStep } from '../../lib/documents';
import { BodySilhouette } from './BodySilhouette';
import { dermatoscopyText, LESION_LABELS, morphologySentence } from '../../lib/clinicalText';
import type { MediaItem } from '../left/media';
import { LOGO_MARK } from './logo';

// HTML-шаблоны документов (DESIGN §7, SPEC §5). В проде тот же JSX рендерится на сервере
// (renderToStaticMarkup → Playwright page.pdf()).

export const CLINIC = {
  name: 'Dermaclinic — центр дерматологии и эстетики',
  // Юр. лицо (наименование, ИНН) и номер лицензии — заполнить, пустые поля в документах не выводятся.
  legal: '',
  address: 'г. Ташкент, ул. Буюк Ипак Йули, 185',
  phone: '+998 77 370 15 15',
  license: '',
  instagram: '@dermaclinic.uz',
  site: 'www.dermaclinic.uz',
};

/** Врач в документах — тот, кто выбран в карте приёма. Не выбран: строка, чтобы вписать от руки. */
const BLANK = '______________________________';
export const visitDoctorLine = (s: Pick<EncounterState, 'doctor'>) => (s.doctor?.name ? `${s.doctor.name}${s.doctor.title ? `, ${s.doctor.title}` : ''}` : BLANK);

/** Документы всегда на русском, какой бы язык ни был в программе. */
const money = (v: number) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Math.round(v))} сум`;
const num = (v: number | string) => String(v).replace('.', ',');

const COURSE = { ACUTE: 'острое', SUBACUTE: 'подострое', CHRONIC: 'хроническое' } as const;
const DISTR = { LIMITED: 'ограниченный', DISSEMINATED: 'распространенный', UNIVERSAL: 'универсальный' } as const;
const STAGE = { PROGRESSIVE: 'прогрессирующая', REGRESSIVE: 'регрессирующая' } as const;
const SEV = { MILD: 'легкая', MODERATE: 'средняя', SEVERE: 'тяжелая' } as const;

/** «Высыпания, зуд, интенсивность зуда по ВАШ 7/10, нарушение сна.» — пустого не печатаем. */
function complaintText(S: EncounterState['soap']['subjective']): string {
  const t = [S.complaintTags.join(', '), S.itchVasScore > 0 && `интенсивность зуда по ВАШ ${S.itchVasScore}/10`, S.sleepDisturbance && 'нарушение сна'].filter(Boolean).join(', ');
  return t && `${t[0].toUpperCase()}${t.slice(1)}.`;
}

/** «Течение хроническое, процесс распространенный, симметричный.» — только то, что врач отметил. */
function processText(O: EncounterState['soap']['objective']): string {
  const parts = [
    O.processCourse && `течение ${COURSE[O.processCourse]}`,
    O.distribution && `процесс ${DISTR[O.distribution]}`,
    O.symmetry && (O.symmetry === 'SYMMETRIC' ? 'симметричный' : 'асимметричный'),
  ].filter(Boolean) as string[];
  return parts.length ? `${parts[0][0].toUpperCase()}${parts.join(', ').slice(1)}.` : '';
}

export function verificationHash(state: EncounterState): string {
  const str = JSON.stringify(state.soap) + state.encounterId;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    h1 = Math.imul(h1 ^ str.charCodeAt(i), 16777619);
    h2 = Math.imul(h2 ^ str.charCodeAt(i), 2246822519);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).toUpperCase();
}

/** QR-код проверки подлинности: ведет на страницу /verify/<hash> сервера клиники. */
function QrMark({ url, size = 22 }: { url: string; size?: number }) {
  return <span className="qr" dangerouslySetInnerHTML={{ __html: qrSvg(url, { color: '#0F3437', sizeCss: `${size}mm` }) }} />;
}

export const verifyUrlFor = (base: string, hash: string) => `${base.replace(/\/$/, '')}/verify/${hash}`;

function usedProjections(state: EncounterState): Projection[] {
  const set = new Set(state.markers.map((m) => m.projection));
  return (['FRONT', 'BACK', 'HEAD_FACE', 'HANDS_FEET'] as Projection[]).filter((p) => set.has(p));
}

function PatientHeaderA4({ state, title, verifyBase }: { state: EncounterState; title: string; verifyBase: string }) {
  const p = state.patient;
  const hash = verificationHash(state);
  return (
    <>
      <header className="a4__clinic">
        <img src={LOGO_MARK} alt="" />
        <div className="a4__brand">
          <div className="a4__clinic-name"><b>DERMA</b>CLINIC</div>
          <div className="a4__clinic-sub">ЦЕНТР ДЕРМАТОЛОГИИ И ЭСТЕТИКИ</div>
        </div>
        <div className="a4__clinic-meta">
          {[CLINIC.legal, CLINIC.address, CLINIC.phone, CLINIC.site, CLINIC.license].filter(Boolean).map((x) => <div key={x}>{x}</div>)}
        </div>
        <div className="a4__check">
          <QrMark url={verifyUrlFor(verifyBase, hash)} size={16} />
          <div className="qr-cap">проверка документа</div>
        </div>
      </header>
      <div className="a4__title">{title}</div>
      <div className="a4__passport avoid">
        <div><span className="a4__k">Амбулаторная карта</span><span className="mono">{p.cardNumber}</span></div>
        <div><span className="a4__k">Дата и время осмотра</span><span className="mono">{dateRu(state.startedAt)} {timeHHMM(state.startedAt)}</span></div>
        <div><span className="a4__k">Пол / возраст</span>{p.sex === 'F' ? 'женский' : 'мужской'}, {formatAge(p.birthDate)}</div>
        <div className="w8"><span className="a4__k">Пациент</span><strong>{p.fullName}</strong>, д. р. <span className="mono">{dateRu(p.birthDate)}</span></div>
        <div><span className="a4__k">Фототип</span>{p.fitzpatrick ? `${p.fitzpatrick} по Фитцпатрику` : 'не определён'}</div>
        <div className="w8"><span className="a4__k">Врач</span>{visitDoctorLine(state)}</div>
        <div><span className="a4__k">Аллергоанамнез</span>{p.allergies.join(', ') || 'не отягощен'}</div>
        {p.address && <div className="w8"><span className="a4__k">Адрес</span>{p.address}</div>}
      </div>
    </>
  );
}

function SignatureFooter({ state }: { state: EncounterState }) {
  const hash = verificationHash(state);
  return (
    <div className="a4__foot avoid">
      <div>
        <div className="a4__sign" />
        <div>{state.doctor?.name ? visitDoctorLine(state) : 'Врач (Ф. И. О.)'}</div>
        <span className="a4__k">Подпись врача, М. П.</span>
      </div>
      <div className="a4__code"><span className="a4__k">Код проверки</span>{hash.slice(0, 8)}-{hash.slice(8)}</div>
    </div>
  );
}

export interface DocProps { state: EncounterState; verifyBase: string }

export function SummaryA4({ state, photos, verifyBase }: DocProps & { photos: MediaItem[] }) {
  const { subjective: S, objective: O, assessment: A, plan: P } = state.soap;
  const d = A.primaryDiagnosis;
  const proj = usedProjections(state);
  const markersOf = (p: Projection) => state.markers.filter((m) => m.projection === p);
  const slot = (arr: string[], s: string) => (arr.includes(s) ? '●' : '');
  const tests = testsToDo(state);
  const complaints = complaintText(S);
  const dermPhotos = state.docs.attachDermatoscopy ? photos.filter((ph) => ph.includeInPdf).slice(0, 4) : [];

  return (
    <div className="a4">
      <PatientHeaderA4 state={state} verifyBase={verifyBase} title="Консультативное заключение врача-дерматовенеролога" />

      {(complaints || S.anamnesisMorbi || S.anamnesisVitae || S.previousTherapySummary) && <h2>Жалобы и анамнез</h2>}
      {complaints && <p><span className="lbl">Жалобы:</span> {complaints}</p>}
      {S.anamnesisMorbi && <p><span className="lbl">Анамнез заболевания:</span> {S.anamnesisMorbi}</p>}
      {S.anamnesisVitae && <p><span className="lbl">Анамнез жизни:</span> {S.anamnesisVitae}</p>}
      {S.previousTherapySummary && <p><span className="lbl">Ранее проведенная терапия:</span> {S.previousTherapySummary}</p>}

      <h2>Status localis</h2>
      <div className="a4__status">
        <div>
          <p>
            {processText(O)} {morphologySentence(O.primaryElements, O.secondaryElements)}
          </p>
          {O.localizationText && <p><span className="lbl">Локализация:</span> {O.localizationText}</p>}
          {O.statusLocalis && <p>{O.statusLocalis}</p>}
          {O.bordersDescription && <p>{O.bordersDescription}</p>}
          {state.markers.map((m) => m.description && (
            <p key={m.id}><span className="lbl">№{m.number}</span> {m.anatomyLabel} ({LESION_LABELS[m.lesionType].toLowerCase()}): {m.description}</p>
          ))}
          {Object.keys(O.dermatoscopy).length > 0 && (
            <p><span className="lbl">Дерматоскопия:</span>{' '}
              {state.markers.filter((m) => O.dermatoscopy[m.id]).map((m) => dermatoscopyText(m, O.dermatoscopy[m.id])).join(' ')} {O.dermatoscopyNotes}
            </p>
          )}
          {O.appendagesStatus && <p><span className="lbl">Придатки кожи:</span> {O.appendagesStatus}</p>}
        </div>
        <div>
          <div className="a4__map">
            {proj.map((p) => <BodySilhouette key={p} className={p === 'HANDS_FEET' ? 'is-wide' : undefined} projection={p} markers={markersOf(p)} />)}
          </div>
          {dermPhotos.length > 0 && (
            <div className="a4__photos">
              {dermPhotos.map((ph) => {
                const mk = state.markers.find((m) => m.id === ph.markerId);
                return (
                  <figure key={ph.id} className="a4__photo">
                    <img src={ph.url} alt="" />
                    <span className="mono">{mk ? `№${mk.number}, ` : ''}{dateRu(ph.date)}</span>
                  </figure>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <h2>Диагноз</h2>
      <p className="a4__dx avoid">
        <span className="mono">{d.icd10Code || '—'}</span> {d.icd10Name}
        {d.clinicalForm ? `. ${d.clinicalForm}` : ''}
        {d.stage ? (d.stage === 'STATIONARY' ? ', стадия ремиссии' : `, ${STAGE[d.stage]} стадия`) : ''}
        {d.severity ? `, ${SEV[d.severity]} степень тяжести` : ''}.
        {Object.keys(A.calculators).length > 0 && ` ${Object.entries(A.calculators).map(([k, v]) => `${k} ${num(v!.score)}${v!.bsaPercent != null ? `, BSA ${num(v!.bsaPercent)}%` : ''}`).join('; ')}.`}
      </p>
      {A.secondaryDiagnoses.length > 0 && <p><span className="lbl">Сопутствующие:</span> {A.secondaryDiagnoses.map((x) => `${x.icd10Code} ${x.icd10Name}`).join('; ')}</p>}
      {A.showDiffInPdf && A.differentialDiagnosis && <p><span className="lbl">Дифференциальный диагноз:</span> {A.differentialDiagnosis}</p>}

      <h2>План лечения</h2>
      {(P.topicalTherapy.length > 0 || P.systemicTherapy.length > 0 || P.extemporalPrescriptions.length > 0) && (
        <table className="avoid">
          <thead>
            <tr><th>Препарат</th><th>Куда и как часто</th><th className="c">Утро</th><th className="c">День</th><th className="c">Вечер</th><th>Курс</th></tr>
          </thead>
          <tbody>
            {P.topicalTherapy.map((t) => (
              <tr key={t.id}>
                <td><strong>{t.drugName}</strong><br />{t.form}, {t.method.toLowerCase()}</td>
                <td>{t.applicationZone}<br />{t.frequency}</td>
                <td className="c">{slot(t.timeOfDaySlot, 'MORNING')}</td>
                <td className="c">{slot(t.timeOfDaySlot, 'DAY')}</td>
                <td className="c">{slot(t.timeOfDaySlot, 'EVENING')}</td>
                <td><span className="mono">{t.durationDays} дн.</span>{t.taperingScheme ? <><br />{t.taperingScheme}</> : null}</td>
              </tr>
            ))}
            {P.extemporalPrescriptions.map((x) => (
              <tr key={x.id}>
                <td><strong>{x.title}</strong><br />экстемпоральная пропись</td>
                <td>{x.applicationZone}<br />{x.sig}</td>
                <td className="c">{slot(x.timeOfDaySlot, 'MORNING')}</td>
                <td className="c">{slot(x.timeOfDaySlot, 'DAY')}</td>
                <td className="c">{slot(x.timeOfDaySlot, 'EVENING')}</td>
                <td className="mono">{x.durationDays} дн.</td>
              </tr>
            ))}
            {P.systemicTherapy.map((t) => (
              <tr key={t.id}>
                <td><strong>{t.drugName}</strong> <span className="mono">{t.dose}</span><br />внутрь</td>
                <td>{t.regimen}, {t.mealRelation}</td>
                <td className="c">{slot(t.timeOfDaySlot, 'MORNING')}</td>
                <td className="c">{slot(t.timeOfDaySlot, 'DAY')}</td>
                <td className="c">{slot(t.timeOfDaySlot, 'EVENING')}</td>
                <td className="mono">{t.durationDays} дн.</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {P.skincareRoutine.length > 0 && (
        <table className="avoid">
          <thead><tr><th>Базовый уход</th><th>Средство</th><th className="c">Утро</th><th className="c">День</th><th className="c">Вечер</th><th /></tr></thead>
          <tbody>
            {P.skincareRoutine.map((c) => (
              <tr key={c.id}><td>{c.step}</td><td>{c.productRecommendation}</td>
                <td className="c">{slot(c.timeOfDaySlot, 'MORNING')}</td><td className="c">{slot(c.timeOfDaySlot, 'DAY')}</td><td className="c">{slot(c.timeOfDaySlot, 'EVENING')}</td><td /></tr>
            ))}
          </tbody>
        </table>
      )}
      <p style={{ marginTop: '3mm' }}>
        <span className="lbl">Рекомендованная диагностика:</span> {tests.join('; ') || 'не требуется'}.
      </p>
      <p><span className="lbl">Контрольная явка:</span> через <span className="mono">{P.followUpDays}</span> дн.</p>
      {P.generalRecommendations && <p><span className="lbl">Рекомендации:</span> {P.generalRecommendations}</p>}

      <SignatureFooter state={state} />
    </div>
  );
}

/**
 * Рецепт по приказу министра здравоохранения РУз № 121 от 01.07.2020 (рег. № 3277, lex.uz/docs/4880063):
 * слева вверху — название и адрес клиники, справа вверху — лицензия частной клиники (п. 17), срок действия — 30 дней (п. 23).
 */
function RxBlank({ state, title, children }: { state: EncounterState; title: string; children: ReactNode }) {
  const p = state.patient;
  return (
    <div className="rx-blank avoid">
      <div className="rx-blank__top">
        <div><strong>{CLINIC.name}</strong><br />{CLINIC.address}<br />{CLINIC.phone}</div>
        <div>{CLINIC.license || <>Лицензия № ______________<br />от ____________ до ____________</>}</div>
      </div>
      <h3>{title}</h3>
      <div className="row"><span className="k">Дата выписки</span><span>{dateRu(state.startedAt)}</span></div>
      <div className="row"><span className="k">Пациент</span><span>{p.fullName}, {formatAge(p.birthDate)}</span></div>
      <div className="row"><span className="k">Врач</span><span>{state.doctor?.name ? visitDoctorLine(state) : ''}</span></div>
      <div className="rp">{children}</div>
      <div className="rx-blank__sign"><span>Подпись и личная печать врача</span><span>Действителен 30 дней со дня выписки</span></div>
    </div>
  );
}

export function PrescriptionsA4({ state }: DocProps) {
  return (
    <div className="a4">
      {rxDrugs(state).map((d, i) => (
        <RxBlank key={d.name + i} state={state} title="Рецепт">
          <div><strong>Rp.:</strong> {d.name}</div>
          <div><strong>D.t.d.</strong> {d.form}, на курс {d.days} дн.</div>
          <div><strong>S.</strong> {d.sig}</div>
        </RxBlank>
      ))}
    </div>
  );
}

export function ExtemporalRxA4({ state }: DocProps) {
  return (
    <div className="a4">
      {state.soap.plan.extemporalPrescriptions.map((x) => (
        <RxBlank key={x.id} state={state} title="Рецепт на изготовление в аптеке">
          <div><strong>Rp.:</strong></div>
          {x.composition.map((c, j) => (
            <div key={j} style={{ paddingLeft: '10mm' }}>{c.ingredient} {c.amount}</div>
          ))}
          <div><strong>{x.form}</strong></div>
          <div><strong>D.S.</strong> {x.sig} Зона: {x.applicationZone || 'очаги поражения'}.</div>
        </RxBlank>
      ))}
    </div>
  );
}

export function MemoA4({ state, verifyBase }: DocProps) {
  const memos = memoFor(state.soap.assessment.primaryDiagnosis.icd10Code);
  return (
    <div className="a4">
      <PatientHeaderA4 state={state} verifyBase={verifyBase} title="Памятка пациента" />
      {memos.map((m) => (
        <div key={m.key} className="avoid">
          <h2>{m.title}</h2>
          <p>{m.text}</p>
        </div>
      ))}
    </div>
  );
}

export function EstimateA4({ state, verifyBase }: DocProps) {
  const items = state.soap.plan.proceduresAndLabs.filter((i) => i.category === 'PRESCRIBED');
  const k = 1 - state.billing.discountPercent / 100;
  const total = items.reduce((s, i) => s + i.quantity * i.unitPrice * k, 0);
  return (
    <div className="a4">
      <PatientHeaderA4 state={state} verifyBase={verifyBase} title="Смета рекомендованных услуг и анализов" />
      <table>
        <thead><tr><th>Код</th><th>Услуга</th><th className="c">Кол-во</th><th>Стоимость</th></tr></thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id}><td className="mono">{i.serviceCode}</td><td>{i.name}</td><td className="c mono">{i.quantity}</td><td className="mono">{money(i.quantity * i.unitPrice * k)}</td></tr>
          ))}
          <tr><td /><td><strong>Итого</strong></td><td /><td className="mono"><strong>{money(total)}</strong></td></tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------------- Mobile ----------------

function FormIcon({ step }: { step: DayStep }) {
  const f = (step.form ?? '').toLowerCase();
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, viewBox: '0 0 24 24' };
  if (step.kind === 'systemic' || f.includes('табл'))
    return <svg {...common}><rect x="3" y="8" width="18" height="8" rx="4" /><path d="M12 8v8" /></svg>; // таблетка
  if (step.kind === 'care' && !f)
    return <svg {...common}><path d="M9 3h6v3H9z" /><path d="M8 6h8l1 3v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9z" /></svg>; // флакон
  if (f.includes('раствор') || f.includes('лосьон') || f.includes('спрей') || f.includes('шампунь') || f.includes('эмульс'))
    return <svg {...common}><path d="M10 2h4v4h-4z" /><path d="M7 9a5 3 0 0 1 10 0v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z" /></svg>; // флакон раствора
  return <svg {...common}><path d="M6 21h12" /><path d="M8 21 7 9h10l-1 12" /><path d="M10 9V6h4v3" /><path d="M11 3h2v3h-2z" /></svg>; // тюбик
}

const SLOT_NAMES = { MORNING: 'Утро', DAY: 'День', EVENING: 'Вечер' } as const;

export function SummaryMobile({ state, verifyBase }: DocProps) {
  const d = state.soap.assessment.primaryDiagnosis;
  const P = state.soap.plan;
  const groups = groupByTimeOfDay(state);
  const memos = memoFor(d.icd10Code).slice(0, 2);
  const tests = testsToDo(state);
  const followDate = new Date(state.startedAt + P.followUpDays * 86400000);
  const proj = usedProjections(state);

  return (
    <div className="mob">
      <div className="mob__head">
        <div className="mob__clinic"><span>{CLINIC.name}</span><span className="mono">{dateRu(state.startedAt)}</span></div>
        <div className="mob__title">{state.patient.fullName}</div>
        {state.doctor?.name && <div className="mob__who">Врач: {visitDoctorLine(state)}</div>}
      </div>

      <div className="mob__dx avoid">
        <div className="mob__dx-k">Ваш диагноз</div>
        <div className="mob__dx-name">{d.icd10Name || 'Диагноз уточняется'}</div>
        <div>{plainDiagnosis(d.icd10Code)}</div>
      </div>

      <h2>План лечения на день</h2>
      {(Object.keys(groups) as (keyof typeof groups)[]).map((slot) =>
        groups[slot].length ? (
          <div key={slot} className="mob__slot avoid">
            <div className="mob__slot-name">{SLOT_NAMES[slot]}</div>
            {groups[slot].map((st, i) => (
              <div key={i} className="mob__step">
                <FormIcon step={st} />
                <div>
                  <div className="mob__step-title">{st.kind === 'care' ? `${st.title}: ${st.detail}` : st.title}</div>
                  {st.kind !== 'care' && <div className="mob__step-detail">{st.detail}</div>}
                </div>
              </div>
            ))}
          </div>
        ) : null,
      )}

      <div className="mob__slot avoid">
        <div className="mob__slot-name">Дополнительно</div>
        <div className="mob__step"><span /><div>Контрольный визит через <strong>{P.followUpDays} дн.</strong>, {dateRu(followDate)}</div></div>
        {tests.length > 0 && <div className="mob__step"><span /><div>Сдать до визита: {tests.join('; ')}</div></div>}
      </div>

      {state.markers.length > 0 && proj.length > 0 && (
        <>
          <h2>Схема очагов</h2>
          <div className="mob__map">
            {proj.map((p) => <BodySilhouette key={p} className={p === 'HANDS_FEET' ? 'is-wide' : undefined} projection={p} markers={state.markers.filter((m) => m.projection === p)} />)}
          </div>
          <ul className="mob__legend">
            {state.markers.map((m) => <li key={m.id}><strong>{m.number}</strong> {m.anatomyLabel}</li>)}
          </ul>
        </>
      )}

      <h2>Важные правила</h2>
      <div className="mob__rule avoid">
        {P.generalRecommendations && <p>{P.generalRecommendations}</p>}
        {memos.map((m) => <p key={m.key}>{m.text}</p>)}
      </div>

      <a className="mob__btn" href={`tel:${CLINIC.phone.replace(/[^+\d]/g, '')}`}>Записаться на повторный приём<br />{CLINIC.phone}</a>

      <div className="mob__foot">
        <div>Проверка подлинности: <a href={verifyUrlFor(verifyBase, verificationHash(state))}>{verificationHash(state).slice(0, 8)}</a></div>
        <div>{CLINIC.address}</div>
      </div>
    </div>
  );
}
