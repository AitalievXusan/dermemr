// Текст назначения: разбор строк клиники на «препарат — как применять — срок», перевод типовых фраз (рус. ↔ узб.)
// и кнопки-подсказки. Перевод срабатывает, только если понятна вся фраза целиком: наполовину переведённое
// назначение опаснее непереведённого. Без React: модуль используют страница листа, печать и тесты.

import type { RxLang, RxText } from './rx';

// ---------- разбор строки листа ----------
const NUM = '(?:\\d+(?:[.,]\\d+)?|½|¼|¾)';
/** С чего начинается «как применять». */
const HOW_RU = new RegExp(`(?:^|\\s)(?:по\\s+)?(?:${NUM}\\s*(?:таб\\.|капс\\.|саше|кап\\.|ч\\. л\\.)|\\d+\\s+раз|на очаги|под повязку)`);
const HOW_UZ = new RegExp(`(?:^|\\s)(?:${NUM}\\s*(?:таб\\.|капс\\.|саше|томчидан|чой қошиқ)|кунига\\s+\\d|кечқурун\\s+кунига|эрталаб\\s+кунига|соат\\s+\\d|ўчоқларга|боғлов остига)`);
/** Срок в конце строки: «10 дней», «1–3 месяца», «постоянно», «ещё 20 дней», «№10». */
const TERM_RU = /^(?:№\s*\d+|(?:до |ещё )?\d+(?:[.,–-]\d+)?\s*(?:дн(?:ей|я)|день|недел[иья]|недель|месяц(?:а|ев)?)(?:\s*\([^)]*\))?|постоянно|до конца \d+-й недели)$/;
const TERM_UZ = /^(?:№\s*\d+|(?:яна )?\d+(?:[.,–-]\d+)?\s*(?:кун|ҳафта|ой)(?:гача)?(?:\s*\([^)]*\))?|доимий|\d+-ҳафта охиригача)$/;

const tidy = (s: string) => s.replace(/^[\s,—–-]+|[\s,—–-]+$/g, '').replace(/\s+/g, ' ');

function splitOne(line: string, how: RegExp, term: RegExp): [string, string, string] {
  let body = line.trim();
  let last = '';
  // срок стоит последним: после запятой (лист курса) или после тире (рекомендации после курса)
  const cut = Math.max(body.lastIndexOf(', '), body.lastIndexOf(' — '));
  if (cut > 0) {
    const tail = tidy(body.slice(cut + 1));
    if (term.test(tail)) { last = tail; body = body.slice(0, cut); }
  }
  const m = body.match(how);
  if (!m || m.index === undefined) return [tidy(body), '', last];
  return [tidy(body.slice(0, m.index)), tidy(body.slice(m.index)), last];
}

const pair = (ru: string, uz: string): RxText => (uz && uz !== ru ? { ru, uz } : { ru });

/** «Витамин D 5000 МЕ 1 таб. в 8:00 — 1 месяц» → препарат, как применять, срок (на двух языках). */
export function splitLine(ru: string, uz: string): { name: RxText; how: RxText; term: RxText } {
  const a = splitOne(ru, HOW_RU, TERM_RU);
  const b = splitOne(uz, HOW_UZ, TERM_UZ);
  return { name: pair(a[0], b[0]), how: pair(a[1], b[1]), term: pair(a[2], b[2]) };
}

// ---------- перевод типовых фраз ----------
const last = (n: string) => Number(n.split(/[–-]/).pop()!.replace(',', '.'));
/** Число и слово: «1 раз», «2 раза», «5 раз»; у дробей — как у 2–4 («1,5 месяца»). */
function ruCount(n: string, one: string, few: string, many: string): string {
  const v = last(n);
  if (!Number.isInteger(v)) return `${n} ${few}`;
  const a = v % 100;
  const b = v % 10;
  return `${n} ${a >= 11 && a <= 14 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many}`;
}
const times = (n: string) => ruCount(n, 'раз', 'раза', 'раз');
export const daysText = (n: string): RxText => ({ ru: ruCount(n, 'день', 'дня', 'дней'), uz: `${n} кун` });
export const weeksText = (n: string): RxText => ({ ru: ruCount(n, 'неделя', 'недели', 'недель'), uz: `${n} ҳафта` });
export const monthsText = (n: string): RxText => ({ ru: ruCount(n, 'месяц', 'месяца', 'месяцев'), uz: `${n} ой` });

type Out = (m: string[]) => string;
type Rule = [RegExp, Out];
const N = '(\\d+(?:[.,–-]\\d+)?|½|¼|¾)';
const T = '(\\d{1,2}[:.]\\d{2})';
const w = (s: string) => new RegExp(`${s}(?![а-яёўқғҳa-z])`, 'iy');
const word = (ru: string, uz: string): [Rule, Rule] => [[w(ru), () => uz], [w(uz), () => ru]];

/** Слова и обороты, которые переводятся один к одному. Длинные стоят раньше коротких. */
const WORDS: [string, string][] = [
  ['вечером перед сном', 'кечқурун ухлашдан олдин'], ['перед сном', 'ухлашдан олдин'],
  ['по понедельникам и четвергам', 'душанба ва пайшанба кунлари'],
  ['во время еды', 'овқат пайтида'], ['после еды', 'овқатдан кейин'], ['до еды', 'овқатдан олдин'], ['натощак', 'оч қоринга'],
  ['через день', 'кун ора'], ['ежедневно', 'ҳар куни'], ['утром', 'эрталаб'], ['в обед', 'тушликда'], ['днём', 'кундузи'], ['вечером', 'кечқурун'],
  ['на кожу головы', 'бош терисига суртиш'], ['на всю кожу', 'бутун терига'], ['на сухую кожу', 'қуруқ терига'], ['на очаги', 'ўчоқларга'], ['на лицо', 'юзга'],
  ['на ногти', 'тирноқларга'], ['на стопы', 'оёқларга'], ['на губы', 'лабларга'], ['на раны', 'яраларга'], ['под повязку', 'боғлов остига'],
  ['тонким слоем', 'юпқа қатлам билан'], ['наружно', 'сиртга'], ['внутрь', 'ичишга'],
  ['по рекомендации ревматолога', 'ревматолог тавсияси билан'], ['при зуде', 'қичишганда'], ['при необходимости', 'зарур бўлганда'], ['постоянно', 'доимий'],
  ['в/м', 'м/о'], ['в/в', 'в/и'], ['капельно', 'томчилаб'], ['ещё', 'яна'], ['затем', 'кейин'], ['или', 'ёки'], ['и', 'ва'], ['крем', 'крем'], ['мазь', 'малҳам'], ['гель', 'гел'],
];

const RU_UZ: Rule[] = [
  [w(`${N}\\s*(?:таб(?:\\.|летк[а-я]*)?|тб\\.?)`), (m) => `${m[1]} таб.`],
  [w(`${N}\\s*(?:капс(?:\\.|ул[а-я]*)?)`), (m) => `${m[1]} капс.`],
  [w(`${N}\\s*саше`), (m) => `${m[1]} саше`],
  [w(`(?:по\\s+)?${N}\\s*(?:кап\\.|капл[а-я]+)`), (m) => `${m[1]} томчидан`],
  [w(`${N}\\s*(?:ч\\.\\s*л\\.|чайн[а-я]+\\s+лож[а-я]+)`), (m) => `${m[1]} чой қошиқ`],
  [w(`1 раз(?:\\s+в\\s+день)?\\s+(утром|вечером)`), (m) => `${/^у/i.test(m[1]) ? 'эрталаб' : 'кечқурун'} кунига 1 маҳал`],
  [w(`1 раз в ${T}`), (m) => `соат ${m[1]} да кунига 1 маҳал`],
  [w(`${N}\\s*раза?\\s+в\\s+(?:день|сутки)`), (m) => `кунига ${m[1]} маҳал`],
  [w(`${N}\\s*раза?\\s+в\\s+неделю`), (m) => `ҳафтасига ${m[1]} марта`],
  [w(`${N}\\s*раза?\\s+в\\s+месяц`), (m) => `ойига ${m[1]} марта`],
  [w(`в ${T}`), (m) => `соат ${m[1]} да`],
  [w(`за ${N} мин(?:\\.|ут[а-ы]?)? до еды`), (m) => `овқатдан ${m[1]} дақиқа олдин`],
  [w(`через ${N} мин(?:\\.|ут[а-ы]?)? после еды`), (m) => `овқатдан ${m[1]} дақиқа кейин`],
  [w(`через ${N} мин(?:\\.|ут[а-ы]?)?`), (m) => `${m[1]} дақиқадан кейин`],
  [w(`до конца (\\d+)-й недели`), (m) => `${m[1]}-ҳафта охиригача`],
  [w(`до ${N} недель`), (m) => `${m[1]} ҳафтагача`],
  [w(`${N}\\s*(?:день|дня|дней)`), (m) => `${m[1]} кун`],
  [w(`${N}\\s*недел(?:я|и|ь|ю)`), (m) => `${m[1]} ҳафта`],
  [w(`${N}\\s*месяц(?:а|ев)?`), (m) => `${m[1]} ой`],
  ...WORDS.map(([ru, uz]) => word(ru.replace(/ /g, '\\s+').replace('ё', '[её]'), uz)[0]),
];

const UZ_RU: Rule[] = [
  [w(`${N}\\s*таб\\.?(?:летка)?`), (m) => `${m[1]} таб.`],
  [w(`${N}\\s*капс\\.?(?:ула)?`), (m) => `${m[1]} капс.`],
  [w(`${N}\\s*саше`), (m) => `${m[1]} саше`],
  [w(`${N}\\s*томчи(?:дан)?`), (m) => `${m[1]} кап.`],
  [w(`${N}\\s*чой қошиқ(?:дан)?`), (m) => `${m[1]} ч. л.`],
  [w(`(эрталаб|кечқурун)\\s+кунига\\s+1\\s+(?:маҳал|марта)`), (m) => `1 раз ${/^э/i.test(m[1]) ? 'утром' : 'вечером'}`],
  [w(`соат\\s+${T}(?:\\s+да)?\\s+кунига\\s+1\\s+(?:маҳал|марта)`), (m) => `1 раз в ${m[1]}`],
  [w(`кунига\\s+${N}\\s+(?:маҳал|марта)`), (m) => `${times(m[1])} в день`],
  [w(`ҳафтасига\\s+${N}\\s+(?:маҳал|марта)`), (m) => `${times(m[1])} в неделю`],
  [w(`ойига\\s+${N}\\s+(?:маҳал|марта)`), (m) => `${times(m[1])} в месяц`],
  [w(`соат\\s+${T}(?:\\s+да)?`), (m) => `в ${m[1]}`],
  [w(`овқатдан\\s+${N}\\s+дақиқа\\s+олдин`), (m) => `за ${m[1]} мин до еды`],
  [w(`овқатдан\\s+${N}\\s+дақиқа\\s+кейин`), (m) => `через ${m[1]} мин после еды`],
  [w(`${N}\\s+дақиқадан\\s+кейин`), (m) => `через ${m[1]} мин`],
  [w('(\\d+)-ҳафта\\s+охиригача'), (m) => `до конца ${m[1]}-й недели`],
  [w(`${N}\\s*ҳафтагача`), (m) => `до ${m[1]} недель`],
  [w(`${N}\\s*кун`), (m) => daysText(m[1]).ru],
  [w(`${N}\\s*ҳафта`), (m) => weeksText(m[1]).ru],
  [w(`${N}\\s*ой`), (m) => monthsText(m[1]).ru],
  ...WORDS.map(([ru, uz]) => word(ru, uz.replace(/ /g, '\\s+'))[1]),
];

/** Знаки, цифры, время в скобках и латиница проходят без изменений. */
const PASS = /[\s,.;:()+/№%\d–—-]+|[a-z][a-z\d-]*/iy;

function convert(text: string, rules: Rule[]): string | null {
  let out = '';
  let at = 0;
  next: while (at < text.length) {
    const start = at === 0 || !/[а-яёўқғҳa-z\d]/i.test(text[at - 1]);
    if (start) {
      for (const [re, to] of rules) {
        re.lastIndex = at;
        const m = re.exec(text);
        if (m && m[0]) { out += to(m as string[]); at += m[0].length; continue next; }
      }
    }
    PASS.lastIndex = at;
    const p = PASS.exec(text);
    if (!p) return null;
    // по одному знаку: после запятой или пробела снова ищем фразу
    const step = /[a-z]/i.test(p[0][0]) ? p[0].length : 1;
    out += text.slice(at, at + step);
    at += step;
  }
  return out;
}

/** Перевод короткой фразы назначения. null — в тексте есть слова, которых нет в списке: остаётся текст врача. */
export const translate = (text: string, to: RxLang): string | null => convert(text, to === 'uz' ? RU_UZ : UZ_RU);

/** Врач изменил текст на одном языке: на втором — перевод, а если он невозможен, тот же текст. Назначение на обоих языках всегда одно. */
export function edited(text: string, lang: RxLang): RxText {
  if (lang === 'ru') { const uz = translate(text, 'uz'); return uz && uz !== text ? { ru: text, uz } : { ru: text }; }
  const ru = translate(text, 'ru');
  return ru && ru !== text ? { ru, uz: text } : { ru: text };
}

/** Слова в названиях, которые пишутся по-узбекски иначе; торговое название не меняется. */
const NAME_WORDS: [RegExp, string, RegExp, string][] = ([['мазь', 'малҳами'], ['гель', 'гел'], ['раствор', 'эритмаси'], ['капли', 'томчи'], ['шампунь', 'шампун'], ['кислота', 'кислотаси'], ['жидкость', 'суюқлиги'], ['ме', 'хб']] as const)
  .map(([ru, uz]) => [new RegExp(`(^|[^а-яёўқғҳ])${ru}(?![а-яёўқғҳ])`, 'gi'), uz, new RegExp(`(^|[^а-яёўқғҳ])${uz}(?![а-яёўқғҳ])`, 'gi'), ru]);
const likeCase = (sample: string, w1: string) => (sample === sample.toUpperCase() && sample.length > 1 ? w1.toUpperCase() : /^[А-ЯЁЎҚҒҲ]/.test(sample) ? w1[0].toUpperCase() + w1.slice(1) : w1);
/** Врач изменил название препарата: форма («мазь», «гель») переводится, само название одинаковое на обоих языках. */
export function editedName(text: string, lang: RxLang): RxText {
  let other = text;
  for (const [ruRe, uz, uzRe, ru] of NAME_WORDS) other = other.replace(lang === 'ru' ? ruRe : uzRe, (m, pre: string) => `${pre}${likeCase(m.slice(pre.length), lang === 'ru' ? uz : ru)}`);
  if (other === text) return { ru: text };
  return lang === 'ru' ? { ru: text, uz: other } : { ru: other, uz: text };
}

/**
 * Врач вписал строку целиком, как на бумаге: «Цинк 1 таб 2 р/д 1 мес» → препарат, способ, срок.
 * Если способа в тексте нет, всё остаётся названием.
 */
export function parseTyped(text: string, lang: RxLang): { name: RxText; how: RxText; term: RxText } {
  let body = expandHow(text, lang).replace(/(\d|½)\s*(таб|капс|кап)(?![а-яё.])/gi, '$1 $2.').replace(/(\d|½)\s*т(?![а-яё.])/gi, '$1 таб.');
  let term = '';
  const m = body.match(/[\s,—–-]+((?:(?:до|ещё|на)\s+)?\d+(?:[.,–-]\d+)?\s*(?:дн|день|дня|дней|нед|недел[а-яь]+|мес|месяц[а-я]*|кун|ҳафта|ой)\.?|постоянно|доимий)\s*$/i);
  if (m && m.index) { term = expandTerm(m[1].replace(/^на\s+/i, ''), lang); body = body.slice(0, m.index); }
  const at = body.match(lang === 'uz' ? HOW_UZ : new RegExp(`${HOW_RU.source}|(?:^|\\s)(?:через день|утром|вечером|наружно)`));
  const name = at?.index ? tidy(body.slice(0, at.index)) : tidy(body);
  const how = at?.index ? tidy(body.slice(at.index)) : '';
  return { name: editedName(name, lang), how: edited(how, lang), term: edited(term, lang) };
}

// ---------- сокращения врача ----------
/** «2 р/д» → «2 раза в день», «7 дн» → «7 дней», «1 мес» → «1 месяц». Срабатывает, когда врач выходит из поля. */
export function expandHow(text: string, lang: RxLang): string {
  return text.trim().replace(/(\d+(?:[–-]\d+)?)\s*р(?:аза?)?\.?\s*(?:\/|в\s+)\s*(д(?:ень)?|сут(?:ки)?|нед(?:елю)?)\.?(?![а-яё])/gi, (_, n: string, u: string) => {
    const week = /^н/i.test(u);
    if (lang === 'uz') return week ? `ҳафтасига ${n} марта` : `кунига ${n} маҳал`;
    return `${times(n)} в ${week ? 'неделю' : 'день'}`;
  });
}
/** Срок: одно число — дни; «2 нед», «3 мес», «10 дн». */
export function expandTerm(text: string, lang: RxLang): string {
  const m = text.trim().match(/^(\d+(?:[.,–-]\d+)?)\s*(д(?:н(?:ей|я)?|ень)?|к(?:ун)?|н(?:ед(?:ел[а-яь]*)?)?|ҳ(?:афта)?|м(?:ес(?:яц(?:а|ев)?)?)?|ой)?\.?$/i);
  if (!m) return text.trim();
  const u = (m[2] ?? 'д')[0].toLowerCase();
  const t = u === 'н' || u === 'ҳ' ? weeksText(m[1]) : u === 'м' || u === 'о' ? monthsText(m[1]) : daysText(m[1]);
  return lang === 'uz' ? t.uz! : t.ru;
}

// ---------- кнопки-подсказки ----------
export interface RxChip { ru: string; uz: string }
type Group = 'dose' | 'freq' | 'time' | 'meal' | 'way' | 'place';
/** Что заменяет кнопка: вторая кнопка той же группы ставится на место первой. */
const CLOCK = '\\d{1,2}[:.]\\d{2}';
const GROUP_RE: Record<Group, Record<RxLang, RegExp>> = {
  dose: { ru: /(?:\d+(?:[.,]\d+)?|½|¼) (?:таб\.|капс\.|саше)/, uz: /(?:\d+(?:[.,]\d+)?|½|¼) (?:таб\.|капс\.|саше)/ },
  // время приёма («в 9:00», «(8:00, 20:00)») относится к кратности: при её смене старое время не остаётся
  freq: {
    ru: new RegExp(`(?:\\d+(?:–\\d+)? раза? в (?:день|неделю)|\\d+ раз(?= (?:утром|вечером))|через день)(?: \\(${CLOCK}[^)]*\\))?|(?:1 раз )?в ${CLOCK}`),
    uz: new RegExp(`(?:(?:кунига|ҳафтасига) \\d+(?:–\\d+)? (?:маҳал|марта)|кун ора)(?: \\(${CLOCK}[^)]*\\))?|соат ${CLOCK}(?: да)?(?: кунига 1 маҳал)?`),
  },
  time: { ru: new RegExp(`вечером перед сном|перед сном|утром|вечером|в обед|днём|(?:1 раз )?в ${CLOCK}`), uz: new RegExp(`кечқурун ухлашдан олдин|ухлашдан олдин|эрталаб|кечқурун|тушликда|кундузи|соат ${CLOCK}(?: да)?(?: кунига 1 маҳал)?`) },
  meal: { ru: /(?:за \d+ мин )?до еды|(?:через \d+ мин )?после еды|во время еды|натощак/, uz: /овқатдан (?:\d+ дақиқа )?(?:олдин|кейин)|овқат пайтида|оч қоринга/ },
  way: { ru: /тонким слоем/, uz: /юпқа қатлам билан/ },
  place: { ru: /на очаги|на лицо|на кожу головы|на всю кожу/, uz: /ўчоқларга|юзга|бош терисига суртиш|бутун терига/ },
};
/** «2 раза в день» и «вечером» вместе не пишут: новая фраза вытесняет старую. */
const MANY: Record<RxLang, RegExp> = { ru: /[2-9] раза? в день(?: \([^)]*\))?/, uz: /кунига [2-9] (?:маҳал|марта)(?: \([^)]*\))?/ };
const ONCE: Record<RxLang, RegExp> = { ru: /вечером перед сном|перед сном|утром|вечером|в обед|днём/, uz: /кечқурун ухлашдан олдин|ухлашдан олдин|эрталаб|кечқурун|тушликда|кундузи/ };
const chip = (g: Group, ru: string, uz: string) => ({ g, ru, uz });
const FREQ = [chip('freq', '1 раз в день', 'кунига 1 маҳал'), chip('freq', '2 раза в день', 'кунига 2 маҳал'), chip('freq', '3 раза в день', 'кунига 3 маҳал'), chip('freq', 'через день', 'кун ора')];
const TIME = [chip('time', 'утром', 'эрталаб'), chip('time', 'вечером', 'кечқурун')];
export type HowChip = ReturnType<typeof chip>;
/** Кнопки для таблеток и капсул. */
export const HOW_SYS: HowChip[] = [
  chip('dose', '1 таб.', '1 таб.'), chip('dose', '1 капс.', '1 капс.'), ...FREQ, ...TIME, chip('time', 'перед сном', 'ухлашдан олдин'),
  chip('meal', 'до еды', 'овқатдан олдин'), chip('meal', 'после еды', 'овқатдан кейин'),
];
/** Кнопки для мазей, кремов, растворов. */
export const HOW_TOP: HowChip[] = [
  ...FREQ, ...TIME, chip('way', 'тонким слоем', 'юпқа қатлам билан'), chip('place', 'на очаги', 'ўчоқларга'), chip('place', 'на лицо', 'юзга'), chip('place', 'на кожу головы', 'бош терисига суртиш'),
];
export const TERMS: RxText[] = [daysText('7'), daysText('10'), daysText('14'), weeksText('3'), monthsText('1'), monthsText('2'), monthsText('3'), { ru: 'постоянно', uz: 'доимий' }];

export const hasChip = (text: string, c: HowChip, lang: RxLang) => new RegExp(`(^|[^а-яёўқғҳ\\d])${(lang === 'uz' ? c.uz : c.ru).replace(/[.]/g, '\\.')}(?![а-яёўқғҳ])`, 'i').test(text);

/** Нажатие кнопки: та же фраза убирается, фраза той же группы заменяется, новая дописывается в конец. */
export function toggleChip(text: string, c: HowChip, lang: RxLang): string {
  const phrase = lang === 'uz' ? c.uz : c.ru;
  const m = text.match(GROUP_RE[c.g][lang]);
  const off = !!m && m[0].toLowerCase() === phrase.toLowerCase();
  const cut = (s: string) => tidy(s.replace(/\s+,/g, ','));
  if (off) return cut(`${text.slice(0, m!.index)}${text.slice(m!.index! + m![0].length)}`);
  const base = c.g === 'time' ? text.replace(MANY[lang], '') : text;
  const at = base.match(GROUP_RE[c.g][lang]);
  const out = at && at.index !== undefined ? `${base.slice(0, at.index)}${phrase}${base.slice(at.index + at[0].length)}` : `${base} ${phrase}`;
  return cut(c.g === 'freq' && MANY[lang].test(phrase) ? out.replace(ONCE[lang], '') : out);
}
