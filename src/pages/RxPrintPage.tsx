import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getRxSheet, peekRxSheet, type ApiError } from '../lib/api';
import { emptyDraft, resetDraft } from '../lib/invoiceDraft';
import { useDoctors } from '../lib/doctors';
import { phoneText } from '../lib/phone';
import { navigate } from '../lib/router';
import { itemFromDoctor } from '../data/invoice';
import { rxNo, rxText, rxWarnings, type RxLine, type RxNote, type RxSheet, type RxText } from '../data/rx';
import { Icon } from '../components/ui/Icon';

// Печатный лист назначений A4 на том же бланке, что и счёт: шапка с логотипом, пациент, диагноз, лекарства, рекомендации, контакты.
// Лекарства всегда на первом листе; рекомендации переходят на второй, только если не помещаются.

const TR = {
  ru: {
    kind: 'ДОКУМЕНТ', title: 'Лист назначений', sub: 'ЦЕНТР ДЕРМАТОЛОГИИ И ЭСТЕТИКИ', patient: 'Пациент', no: '№ листа', birth: 'Дата рождения', sex: 'Пол', F: 'Ж', M: 'М',
    date: 'Дата', phone: 'Телефон', address: 'Адрес', dx: 'Диагноз', doctor: 'Врач', drug: 'Препарат', how: 'Как применять', term: 'Срок', notes: 'Рекомендации', next: 'Контрольный приём',
    sign: 'Подпись врача', stamp: 'М. П.', site: 'Сайт', page: 'Стр. {a} из {b}', cont: 'Рекомендации — на следующем листе', more: 'Продолжение на следующем листе', back: 'Изменить лист', print: 'Печать', other: 'Ўзбекча',
    fresh: 'Новый лист', invoice: 'Счёт этому пациенту', own: 'Эти строки врач вписал по-русски, перевода у них нет: {x}. Чтобы напечатать их на узбекском, включите узбекский язык сайта и поправьте лист.',
  },
  uz: {
    kind: 'ҲУЖЖАТ', title: 'Тайинловлар варақаси', sub: 'ДЕРМАТОЛОГИЯ ВА ЭСТЕТИКА МАРКАЗИ', patient: 'Бемор', no: 'Варақа №', birth: 'Туғилган санаси', sex: 'Жинси', F: 'Аёл', M: 'Эркак',
    date: 'Сана', phone: 'Телефон', address: 'Манзил', dx: 'Ташхис', doctor: 'Шифокор', drug: 'Дори', how: 'Қўллаш усули', term: 'Муддати', notes: 'Тавсиялар', next: 'Назорат қабули',
    sign: 'Шифокор имзоси', stamp: 'М. Ў.', site: 'Сайт', page: '{a}-бет, жами {b}', cont: 'Тавсиялар — кейинги варақда', more: 'Давоми кейинги варақда', back: 'Варақани ўзгартириш', print: 'Чоп этиш', other: 'Русский',
    fresh: 'Янги варақа', invoice: 'Шу беморга ҳисоб', own: 'Бу қаторларни шифокор русча ёзган, таржимаси йўқ: {x}. Уларни ўзбекча чоп этиш учун варақани очиб, матнни ўзбекча ёзинг.',
  },
} as const;

const MONTHS = {
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  uz: ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'],
};
const ddmmyyyy = (iso: string) => (iso ? iso.split('-').reverse().join('.') : '');
/** «26 января 2027 г.» / «2027 йил 26 январ». */
const longDate = (iso: string, lang: 'ru' | 'uz') => {
  const [y, m, d] = iso.split('-').map(Number);
  return lang === 'uz' ? `${y} йил ${d} ${MONTHS.uz[m - 1]}` : `${d} ${MONTHS.ru[m - 1]} ${y} г.`;
};
/** Текст врача, который остался русским и в узбекском листе. */
const untranslated = (x: RxText) => !x.uz && /[а-яё]{3,}/i.test(x.ru) && !/[ўқғҳ]/i.test(x.ru);

/** Плотность вёрстки и порядок попыток: всё на одном листе — свободно, средне, плотно; затем рекомендации на втором. */
const LEVELS = ['', ' rxp--mid', ' invp--dense', ' invp--dense invp--tight'];
const PLANS = [0, 1, 2].map((level) => ({ level, split: false })).concat([0, 1, 2, 3].map((level) => ({ level, split: true })));

/** Список длиннее страницы: строки делятся по измеренной высоте. */
function divide(page: HTMLElement, rows: string): number[] {
  const heights = [...page.querySelectorAll<HTMLElement>(rows)].map((r) => r.offsetHeight);
  const room = heights.reduce((a, b) => a + b, 0) - (page.scrollHeight - page.clientHeight) - 76; // место для «продолжение» и номера страницы
  const out: number[] = [];
  let sum = 0;
  let n = 0;
  for (const h of heights) {
    if (n && sum + h > room) { out.push(n); n = 0; sum = 0; }
    n += 1;
    sum += h;
  }
  return [...out, n];
}
/** Делит список по найденным размерам; ни одна строка не теряется, даже если размеры устарели. */
function cut<T>(list: T[], sizes: number[] | null): T[][] {
  const out: T[][] = [];
  let from = 0;
  for (const n of sizes ?? [list.length]) { out.push(list.slice(from, from + n)); from += n; }
  if (from < list.length) out.push(list.slice(from));
  return out;
}
/** Число и единица не расходятся по строкам: «300 мг», «1 таб.». */
const keep = (x: string) => x.replace(/(\d|½) (?=(?:мг|мкг|г|мл|МЕ|ХБ|ЕД|таб|капс|саше|кап|раз|дн|день|недел|месяц|кун|ой|ҳафта|маҳал|мин|дақиқа)(?![а-яё]*-))/g, '$1\u00a0');

/** Открывает лист; для каждой версии листа и языка бланк верстается заново. */
export function RxPrintPage({ id, lang }: { id: string; lang: 'ru' | 'uz' }) {
  const [s, setS] = useState<RxSheet | null>(() => peekRxSheet(id));
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    // лист уже на экране — обрыв связи его не закрывает, удалённый на другом компьютере лист закрывается
    getRxSheet(id).then((x) => { if (live) setS(x); }).catch((e: ApiError) => { if (live && (!peekRxSheet(id) || e.status === 404)) setError(e.message); });
    return () => { live = false; };
  }, [id]);
  if (error) return <div className="page-msg">Не удалось открыть лист: {error}. <a href="#/rx">{TR.ru.fresh}</a></div>;
  if (s?.id !== id) return <div className="page-msg">Загрузка…</div>;
  return <Blank key={`${id}-${s.updatedAt}-${lang}`} s={s} lang={lang} />;
}

function Blank({ s, lang }: { s: RxSheet; lang: 'ru' | 'uz' }) {
  const [plan, setPlan] = useState(0);
  const [noteLevel, setNoteLevel] = useState(0);
  const [chunks, setChunks] = useState<number[] | null>(null);
  const [noteChunks, setNoteChunks] = useState<number[] | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const doctors = useDoctors();
  const t = TR[lang];

  /** Вёрстка меняется, пока все страницы не поместятся: сначала плотность, затем второй лист, в крайнем случае — деление списка. */
  const fit = () => {
    const over = [...(wrap.current?.querySelectorAll<HTMLElement>('.invp') ?? [])].find((e) => e.scrollHeight > e.clientHeight + 1);
    if (!over) return;
    if (over.dataset.kind === 'notes') {
      if (noteLevel < LEVELS.length - 1) setNoteLevel(noteLevel + 1);
      else if (!noteChunks) setNoteChunks(divide(over, '.rxp__notes li'));
    } else if (plan < PLANS.length - 1) setPlan(plan + 1);
    else if (!chunks) setChunks(divide(over, '.rxp__table tbody tr'));
  };
  useLayoutEffect(fit);
  useEffect(() => {
    void document.fonts?.ready.then(fit);
    window.addEventListener('beforeprint', fit);
    return () => window.removeEventListener('beforeprint', fit);
  });

  // Листы стационара печатаются в альбомной ориентации, этот — в книжной: правило действует, пока лист открыт
  useEffect(() => {
    const st = document.createElement('style');
    st.textContent = '@media print { @page { size: A4 portrait; margin: 0; } }';
    document.head.appendChild(st);
    return () => st.remove();
  }, []);

  useEffect(() => {
    const prev = document.title;
    document.title = `${t.title} ${rxNo(s.number)}${s.patient.fio ? ` — ${s.patient.fio}` : ''}`;
    return () => { document.title = prev; };
  }, [s, t]);

  const p = s.patient;
  const { level, split } = PLANS[plan];
  const warnings = rxWarnings(s.lines, lang);
  const drugs = cut(s.lines, chunks);
  const pages: { kind: 'drugs' | 'notes'; cls: string; lines: RxLine[]; notes: RxNote[]; end: boolean }[] = drugs.map((lines, i) => ({
    kind: 'drugs', cls: LEVELS[level], lines, notes: !split && i === drugs.length - 1 ? s.notes : [], end: false,
  }));
  if (split && (s.notes.length > 0 || s.next)) {
    pages.push(...cut(s.notes, noteChunks).map((notes) => ({ kind: 'notes' as const, cls: LEVELS[noteLevel], lines: [], notes, end: false })));
  }
  pages[pages.length - 1].end = true; // на последнем листе — дата контрольного приёма
  const total = pages.length;
  const foreign = lang === 'uz' ? [...s.lines.flatMap((l) => [l.how, l.term]), ...s.notes.map((n) => n.text)].filter(untranslated).map((x) => `«${x.ru.length > 40 ? `${x.ru.slice(0, 40)}…` : x.ru}»`) : [];

  const field = (k: string, v: string, cls = '', blank = false) => (
    <div className={cls}><span className="invp__k">{k}</span><span className="invp__v">{v || (blank ? <i className="rxp__blank" /> : '—')}</span></div>
  );
  const toInvoice = () => {
    const d = doctors.find((x) => x.id === s.doctor.id);
    resetDraft({ ...emptyDraft(), patient: { ...p }, items: d ? [itemFromDoctor(d)] : [] });
    navigate('/invoice');
  };
  let n = 0;

  return (
    <div className="invp-wrap" ref={wrap}>
      <div className="dhp-tools no-print">
        <a className="btn btn--ghost btn--tall" href={`#/rx/${s.id}`}><Icon name="arrowLeft" /> {t.back}</a>
        <a className="btn btn--ghost btn--tall" href={`#/rx/${s.id}/print/${lang === 'uz' ? 'ru' : 'uz'}`}>{t.other}</a>
        <a className="btn btn--ghost btn--tall" href="#/rx"><Icon name="plus" /> {t.fresh}</a>
        <button type="button" className="btn btn--ghost btn--tall" onClick={toInvoice}><Icon name="receipt" /> {t.invoice}</button>
        <button type="button" className="btn btn--primary btn--tall" onClick={() => window.print()}><Icon name="printer" /> {t.print}</button>
      </div>
      {foreign.length > 0 && <p className="rxp-own no-print"><Icon name="alert" size={16} /> {t.own.replace('{x}', foreign.slice(0, 4).join(', '))}</p>}
      {pages.map((pg, pi) => {
        const first = pi === 0;
        const lastDrugs = pi === drugs.length - 1;
        return (
          <article key={pi} data-kind={pg.kind} className={`invp rxp${pg.cls}`} lang={lang === 'uz' ? 'uz-Cyrl' : 'ru'}>
            <header className="invp__head">
              <img src={`${import.meta.env.BASE_URL}brand/logo-mark-light.png`} alt="" />
              <div className="invp__brand">
                <div className="invp__name"><b>DERMA</b>CLINIC</div>
                <div className="invp__sub">{t.sub}</div>
              </div>
              <div className="invp__title"><small>{t.kind}</small>{t.title}</div>
            </header>
            {first ? (
              <section className="invp__pat">
                {field(t.patient, p.fio, 'w2 is-strong', true)}
                {field(t.no, rxNo(s.number), 'is-strong')}
                {field(t.birth, ddmmyyyy(p.birthDate), '', true)}
                {field(t.sex, p.sex ? t[p.sex] : '')}
                {field(t.date, ddmmyyyy(s.date))}
                {field(t.phone, phoneText(p.phone))}
                {field(t.address, p.address, 'w2')}
                <div className="w2 rxp__dx"><span className="invp__k">{t.dx}</span><span className="invp__v">{rxText(s.dx.text, lang) ? <>{rxText(s.dx.text, lang)}{s.dx.icd && <small>{s.dx.icd}</small>}</> : <i className="rxp__blank" />}</span></div>
                <div className="rxp__dx"><span className="invp__k">{t.doctor}</span><span className="invp__v">{s.doctor.name}{s.doctor.title && <small>{(lang === 'uz' && s.doctor.titleUz) || s.doctor.title}</small>}</span></div>
              </section>
            ) : (
              <section className="invp__pat rxp__short">
                {field(t.patient, p.fio, 'is-strong', true)}
                {field(t.no, rxNo(s.number))}
                {field(t.date, ddmmyyyy(s.date))}
              </section>
            )}
            {pg.lines.length > 0 && (
              <table className="invp__table rxp__table">
                <colgroup><col style={{ width: '9mm' }} /><col style={{ width: '65mm' }} /><col /><col style={{ width: '30mm' }} /></colgroup>
                <thead><tr><th className="c">№</th><th>{t.drug}</th><th>{t.how}</th><th>{t.term}</th></tr></thead>
                <tbody>
                  {pg.lines.map((l) => {
                    n += 1;
                    const name = keep(rxText(l.name, lang));
                    const how = keep(rxText(l.how, lang));
                    const term = keep(rxText(l.term, lang));
                    return (
                      <tr key={l.id}>
                        <td className="c">{n}</td>
                        {how || term ? <><td className="rxp__drug">{name}</td><td>{how}</td><td>{term}</td></> : <td className="rxp__drug" colSpan={3}>{name}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {lastDrugs && warnings.map((w) => <p key={w} className="rxp__warn">{w}</p>)}
            {pg.notes.length > 0 && (
              <section className="rxp__notes">
                <h2>{t.notes}</h2>
                <ol style={{ counterReset: `rx ${s.notes.indexOf(pg.notes[0])}` }}>{pg.notes.map((x) => <li key={x.id}>{keep(rxText(x.text, lang))}</li>)}</ol>
              </section>
            )}
            {pg.end && s.next && <div className="invp__total rxp__next"><span>{t.next}</span><b>{longDate(s.next, lang)}</b></div>}
            {!pg.end && <p className="invp__next">{lastDrugs && s.notes.length > 0 ? t.cont : t.more}</p>}
            <div className="invp__bottom">
              <div className="invp__sign"><span>{t.sign}<i /></span><span className="rxp__stamp">{t.stamp}</span></div>
              {total > 1 && <div className="invp__pg">{t.page.replace('{a}', String(pi + 1)).replace('{b}', String(total))}</div>}
            </div>
            <footer className="invp__foot">
              <div>{t.address}: <b>{(lang === 'uz' && s.clinic.addressUz) || s.clinic.address}</b></div>
              <div>{t.phone}: <b>{s.clinic.phone}</b></div>
              <div>Instagram: <b>{s.clinic.instagram}</b></div>
              <div>{t.site}: <b>{s.clinic.site}</b></div>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
