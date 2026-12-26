import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getInvoice, peekInvoice, type ApiError } from '../lib/api';
import { invoiceNo, invoicePages, type Invoice } from '../data/invoice';
import { Icon } from '../components/ui/Icon';
import { phoneText } from '../lib/phone';

// Печатный счёт A4 (книжная) в стиле бланка клиники: шапка с логотипом, данные пациента, услуги, итог, контакты.

const TR = {
  ru: {
    kind: 'ДОКУМЕНТ', title: 'Счёт на оплату', sub: 'ЦЕНТР ДЕРМАТОЛОГИИ И ЭСТЕТИКИ', patient: 'Пациент', no: '№ счёта', birth: 'Дата рождения', sex: 'Пол', F: 'Ж', M: 'М',
    date: 'Дата счёта', phone: 'Телефон', address: 'Адрес', name: 'Наименование услуги', qty: 'Кол-во', price: 'Цена, сум', sum: 'Сумма, сум', total: 'Итого к оплате', cur: 'сум',
    cashier: 'Оплату принял(а)', sign: 'Пациент', site: 'Сайт', page: 'Стр. {a} из {b}', next: 'Продолжение на следующем листе', back: 'Изменить счёт', print: 'Печать', other: 'Ўзбекча', fresh: 'Новый счёт',
  },
  uz: {
    kind: 'ҲУЖЖАТ', title: 'Тўлов ҳисоби', sub: 'ДЕРМАТОЛОГИЯ ВА ЭСТЕТИКА МАРКАЗИ', patient: 'Бемор', no: 'Ҳисоб №', birth: 'Туғилган санаси', sex: 'Жинси', F: 'Аёл', M: 'Эркак',
    date: 'Ҳисоб санаси', phone: 'Телефон', address: 'Манзил', name: 'Хизмат номи', qty: 'Сони', price: 'Нархи, сўм', sum: 'Суммаси, сўм', total: 'Жами тўловга', cur: 'сўм',
    cashier: 'Тўловни қабул қилди', sign: 'Бемор', site: 'Сайт', page: '{a}-бет, жами {b}', next: 'Давоми кейинги варақда', back: 'Ҳисобни ўзгартириш', print: 'Чоп этиш', other: 'Русский', fresh: 'Янги ҳисоб',
  },
} as const;

const ddmmyyyy = (iso: string) => (iso ? iso.split('-').reverse().join('.') : '');
const num = (n: number) => n.toLocaleString('ru-RU');

export function InvoicePrintPage({ id, lang }: { id: string; lang: 'ru' | 'uz' }) {
  const [inv, setInv] = useState<Invoice | null>(() => peekInvoice(id));
  const [error, setError] = useState('');
  const [tight, setTight] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const t = TR[lang];

  // Длинные названия занимают две строки: если лист не помещается на страницу, строки уплотняются
  const fit = () => {
    if (tight < 2 && [...(wrap.current?.querySelectorAll('.invp') ?? [])].some((e) => e.scrollHeight > e.clientHeight + 1)) setTight(tight + 1);
  };
  useLayoutEffect(fit);
  useEffect(() => {
    void document.fonts?.ready.then(fit);
    window.addEventListener('beforeprint', fit);
    return () => window.removeEventListener('beforeprint', fit);
  });

  useEffect(() => {
    // счёт уже на экране — обрыв связи его не закрывает, удалённый на другом компьютере счёт закрывается
    getInvoice(id).then(setInv).catch((e: ApiError) => { if (!peekInvoice(id) || e.status === 404) setError(e.message); });
  }, [id]);

  // Листы стационара печатаются в альбомной ориентации, счёт — в книжной: правило действует, пока открыт счёт
  useEffect(() => {
    const st = document.createElement('style');
    st.textContent = '@media print { @page { size: A4 portrait; margin: 0; } }';
    document.head.appendChild(st);
    return () => st.remove();
  }, []);

  useEffect(() => {
    const prev = document.title;
    if (inv) document.title = `${t.title} ${invoiceNo(inv.number)}${inv.patient.fio ? ` — ${inv.patient.fio}` : ''}`;
    return () => { document.title = prev; };
  }, [inv, t]);

  if (error) return <div className="page-msg">Не удалось открыть счёт: {error}. <a href="#/invoice">{TR.ru.fresh}</a></div>;
  if (!inv) return <div className="page-msg mono">Загрузка…</div>;

  const p = inv.patient;
  const { pages, dense } = invoicePages(inv.items);
  const level = Math.max(dense ? 1 : 0, tight);
  let n = 0;
  const field = (k: string, v: string, cls = '') => <div className={cls}><span className="invp__k">{k}</span><span className="invp__v">{v || '—'}</span></div>;

  return (
    <div className="invp-wrap" ref={wrap}>
      <div className="dhp-tools no-print">
        <a className="btn btn--ghost btn--tall" href={`#/invoice/${id}`}><Icon name="arrowLeft" /> {t.back}</a>
        <a className="btn btn--ghost btn--tall" href={`#/invoice/${id}/print/${lang === 'uz' ? 'ru' : 'uz'}`}>{t.other}</a>
        <a className="btn btn--ghost btn--tall" href="#/invoice"><Icon name="plus" /> {t.fresh}</a>
        <button type="button" className="btn btn--primary btn--tall" onClick={() => window.print()}><Icon name="printer" /> {t.print}</button>
      </div>
      {pages.map((items, pi) => {
        const last = pi === pages.length - 1;
        return (
          <article key={pi} className={`invp${level ? ' invp--dense' : ''}${level > 1 ? ' invp--tight' : ''}`} lang={lang === 'uz' ? 'uz-Cyrl' : 'ru'}>
            <header className="invp__head">
              <img src={`${import.meta.env.BASE_URL}brand/logo-mark-light.png`} alt="" />
              <div className="invp__brand">
                <div className="invp__name"><b>DERMA</b>CLINIC</div>
                <div className="invp__sub">{t.sub}</div>
              </div>
              <div className="invp__title"><small>{t.kind}</small>{t.title}</div>
            </header>
            <section className="invp__pat">
              {field(t.patient, p.fio, 'w2 is-strong')}
              {field(t.no, invoiceNo(inv.number), 'is-strong')}
              {field(t.birth, ddmmyyyy(p.birthDate))}
              {field(t.sex, p.sex ? t[p.sex] : '')}
              {field(t.date, ddmmyyyy(inv.date))}
              {field(t.phone, phoneText(p.phone))}
              {field(t.address, p.address, 'w2')}
            </section>
            <table className="invp__table">
              <colgroup><col style={{ width: '9mm' }} /><col /><col style={{ width: '18mm' }} /><col style={{ width: '30mm' }} /><col style={{ width: '32mm' }} /></colgroup>
              <thead><tr><th className="c">№</th><th>{t.name}</th><th className="c">{t.qty}</th><th className="r">{t.price}</th><th className="r">{t.sum}</th></tr></thead>
              <tbody>
                {items.map((it) => {
                  n += 1;
                  return (
                    <tr key={it.id}>
                      <td className="c">{n}</td><td>{lang === 'uz' ? it.nameUz || it.name : it.name}</td><td className="c">{it.qty}</td><td className="r">{num(it.price)}</td><td className="r">{num(it.qty * it.price)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {last ? <div className="invp__total"><span>{t.total}</span><b>{num(inv.total)} {t.cur}</b></div> : <p className="invp__next">{t.next}</p>}
            <div className="invp__bottom">
              {last && <div className="invp__sign"><span>{t.cashier}<i /></span><span>{t.sign}<i /></span></div>}
              {pages.length > 1 && <div className="invp__pg">{t.page.replace('{a}', String(pi + 1)).replace('{b}', String(pages.length))}</div>}
            </div>
            <footer className="invp__foot">
              <div>{t.address}: <b>{(lang === 'uz' && inv.clinic.addressUz) || inv.clinic.address}</b></div>
              <div>{t.phone}: <b>{inv.clinic.phone}</b></div>
              <div>Instagram: <b>{inv.clinic.instagram}</b></div>
              <div>{t.site}: <b>{inv.clinic.site}</b></div>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
