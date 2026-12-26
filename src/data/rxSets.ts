import type { Guideline, GuidelineDrug } from '../lib/guidelines';
import { drugInGuideline, parseDurationDays, parseFrequency } from '../lib/guidelines';
import { DRUGS, findDrug } from './drugs';
import type { DayTemplate, NosStage } from './dayHospital';
import { NOSOLOGIES, buildNos, formForIcd, nosDef, stdInGuide, templateForIcd } from './nosologies';
import { buildVit, stdOf } from './vitBuilder';
import { SKIN, rxName, type RxDx, type RxLine, type RxText } from './rx';
import { daysText, splitLine } from './rxText';

// Готовые строки для листа назначений: из листов клиники (дневной стационар, лечение дома) и из стандартов МЗ РУз.
// Дозы и сроки здесь не придумываются: они разбираются из тех же строк, по которым собирается дневной стационар.

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
/** Основа названия: «Клензит гель (адапален)» и «Клензит гель» — один препарат. */
const drugWord = (name: string) => {
  const p = norm(name).split(' ');
  return p[0] === 'витамин' ? p.slice(0, 2).join(' ') : p[0];
};
const tokens = (s: string) => new Set(norm(s).split(/[\s(),]+/).filter(Boolean));
const inside = (a: string, b: string) => { const t = tokens(b); return [...tokens(a)].every((x) => t.has(x)); };

/** Жидкости и средства без формы в названии: «наружно» пишется в листе, чтобы их не приняли внутрь. */
function outer(l: RxLine): RxLine {
  if (!l.top || SKIN.test(l.name.ru) || /наруж|очаг|кож|повязк|лиц|ногт/i.test(l.how.ru)) return l;
  const uz = l.how.uz ?? l.how.ru;
  return { ...l, how: { ru: ['наружно', l.how.ru].filter(Boolean).join(', '), uz: ['сиртга', uz].filter(Boolean).join(', ') } };
}

export interface SetParams { age: number | null; sex: '' | 'F' | 'M'; icd: string; stage?: NosStage; today: string }

const INJECTION = /в\/м|в\/в|п\/к/;
/** «№10» у препарата, который принимают раз в день, — это 10 дней. */
const plainTerm = (t: RxText): RxText => { const m = t.ru.match(/^№\s*(\d+)$/); return m ? daysText(m[1]) : t; };

/** Лечение дома из листов клиники для этой нозологии: сроки — из рекомендаций после курса, подробности приёма — из листа. */
export function clinicSet(key: DayTemplate, p: SetParams): RxLine[] {
  if (key === 'empty') return [];
  const built = key === 'vit'
    ? buildVit({ age: p.age, params: { stage: p.stage === 'stat' ? 'stat' : 'prog', course: 1, setton: false, eptaBack: false }, startDate: p.today })
    : buildNos({ key, age: p.age, params: { form: formForIcd(key, p.icd), stage: p.stage ?? 'prog', course: 1, minox: p.sex === 'F' ? '2' : '5', proc: 'alt' } });
  const after = built.after.map((a) => ({ ...splitLine(a.ru, a.uz), used: false }));
  const out: RxLine[] = [];
  for (const r of built.rows) {
    if (r.sec === 'phys' || INJECTION.test(r.ru)) continue;
    const s = splitLine(r.ru, r.uz);
    const word = drugWord(s.name.ru);
    const a = after.find((x) => !x.used && drugWord(x.name.ru) === word);
    let line = { name: s.name, how: s.how, term: plainTerm(s.term) };
    if (a) {
      a.used = true;
      const sameDrug = inside(a.name.ru, s.name.ru); // «Изона 10 мг» после курса и «Изона капс. 20 мг» в курсе — разные дозы
      const extra = a.term.ru.match(/^ещё (\d+) дн/);
      const base = s.term.ru.match(/^(\d+) дн/);
      line = {
        name: sameDrug ? s.name : a.name,
        how: sameDrug && r.key !== 'epta' && inside(a.how.ru, s.how.ru) ? s.how : a.how.ru ? a.how : s.how,
        term: extra && base ? daysText(String(Number(extra[1]) + Number(base[1]))) : !a.term.ru || /^до конца/.test(a.term.ru) ? plainTerm(s.term) : a.term,
      };
    }
    out.push(outer({ id: '', key: `c:${word}`, ...(r.sec === 'top' ? { top: true } : {}), ...line }));
  }
  for (const a of after) {
    if (a.used) continue;
    const top = SKIN.test(a.name.ru);
    out.push(outer({ id: '', key: `c:${drugWord(a.name.ru)}`, ...(top ? { top: true } : {}), name: a.name, how: a.how, term: plainTerm(a.term) }));
  }
  return out;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Препарат стандарта МЗ: в лист переносятся название, кратность и срок, если они распознаны; остальное вписывает врач. */
export function standardLine(g: Guideline, d: GuidelineDrug): RxLine {
  const freq = parseFrequency(d.d).replace('в сутки', 'в день');
  const days = parseDurationDays(d.d);
  const n = freq.match(/^(\S+) раза? в (день|неделю)$/);
  const uz = n ? (n[2] === 'день' ? `кунига ${n[1]} маҳал` : `ҳафтасига ${n[1]} марта`) : '';
  return outer({
    id: '', key: `m:${g.id}:${g.drugs.indexOf(d)}`, ...(d.g === 'topical' ? { top: true } : {}),
    name: { ru: cap(d.n.replace(/\s+/g, ' ').trim()) },
    how: freq ? { ru: freq, ...(uz ? { uz } : {}) } : { ru: '' },
    term: days ? daysText(String(days)) : { ru: '' },
  });
}

// ---------- диагноз ----------
/** Частые диагнозы — кнопками; всё остальное находится поиском по названию и коду. */
export const QUICK_DX: (RxDx & { short?: RxText })[] = [
  { icd: 'L80', text: { ru: 'Витилиго' } },
  { icd: 'L70', text: { ru: 'Акне' } },
  { icd: 'L90.5', text: { ru: 'Постакне' } },
  { icd: 'L64', text: { ru: 'Андрогенная алопеция', uz: 'Андроген алопеция' } },
  { icd: 'L63', text: { ru: 'Гнёздная алопеция', uz: 'Ўчоқли алопеция' } },
  { icd: 'B35.3', text: { ru: 'Эпидермофития (микоз стоп)', uz: 'Эпидермофития (оёқ микози)' }, short: { ru: 'Эпидермофития' } },
];

/** Узбекские названия частых диагнозов: официальный список МКБ-10 в программе только на русском. Берётся самый длинный подходящий код. */
const DX_UZ: Record<string, string> = {
  L80: 'Витилиго', L70: 'Акне', 'L90.5': 'Постакне', L71: 'Розацеа', 'L71.0': 'Периорал дерматит', L63: 'Ўчоқли алопеция', L64: 'Андроген алопеция', 'L65.0': 'Телоген соч тўкилиши',
  L40: 'Псориаз', 'L40.3': 'Кафт-товон псориази', 'L40.4': 'Томчисимон псориаз', L43: 'Қизил ясси темиратки', L42: 'Пушти темиратки', L20: 'Атопик дерматит', L21: 'Себореяли дерматит', L30: 'Экзема',
  'L30.1': 'Дисгидротик экзема', L23: 'Аллергик контакт дерматит', L24: 'Контакт дерматит', L27: 'Токсидермия', L28: 'Почесуха', 'L28.0': 'Нейродермит', L50: 'Эшакеми', L95: 'Тери васкулити', L93: 'Қизил югурук',
  L94: 'Чегараланган склеродермия', 'L73.2': 'Гидраденит', L82: 'Себореяли кератоз', D22: 'Хол (невус)', 'B35.0': 'Бош териси микози', 'B35.1': 'Тирноқ микози', 'B35.3': 'Оёқ микози', 'B35.4': 'Тана териси микози',
  'B35.6': 'Чов эпидермофитияси', 'B36.0': 'Ранг-баранг темиратки', 'B37.2': 'Тери ва тирноқ кандидози', B07: 'Вирусли сўгаллар', 'B08.1': 'Контагиоз моллюск', B02: 'Ўраб олувчи темиратки', B86: 'Қўтир',
};
/** Диагноз из МКБ-10: в русском листе — официальное название, в узбекском — привычное, если оно есть. */
export function dxFromIcd(code: string, name: string): RxDx {
  const key = Object.keys(DX_UZ).filter((k) => code.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  return { icd: code, text: key && DX_UZ[key] !== name ? { ru: name, uz: DX_UZ[key] } : { ru: name } };
}

export interface DxFound extends RxDx { /** Как показать в списке: официальное название различает близкие коды. */ label?: string }
/** Нозологии клиники по названию (рус. или узб.) — раньше официальных названий МКБ: «акне», «псориаз», «темиратки». */
export function searchNosologies(q: string): DxFound[] {
  const s = norm(q);
  if (s.length < 2) return [];
  const forms = QUICK_DX.filter((x) => norm(x.text.ru).includes(s) || norm(x.text.uz ?? '').includes(s) || x.icd.toLowerCase().startsWith(s));
  const rest = NOSOLOGIES.filter((n) => n.key !== 'empty' && n.key !== 'alopecia' && (norm(n.ru).includes(s) || norm(n.uz).includes(s)))
    .map((n): DxFound => ({ icd: n.icd[0], text: n.uz !== n.ru ? { ru: n.ru, uz: n.uz } : { ru: n.ru } }));
  return [...forms, ...rest.filter((r) => !forms.some((f) => f.icd === r.icd))].slice(0, 6);
}

export const setKeyFor = (icd: string): DayTemplate => templateForIcd(icd);
export const setTitle = (key: DayTemplate) => nosDef(key);

// ---------- торговое название → действующее вещество ----------
const INN: [RegExp, string][] = [
  [/дерм[оа]вейт|клобетазол/, 'клобетазол'], [/комфодерм|адвантан|метилпреднизолон/, 'метилпреднизолон'], [/элоком|момат|унидерм|мометазон/, 'мометазон'],
  [/тридокс|тридерм|акридерм|целестодерм|белодерм|дипроспан|бетаметазон/, 'бетаметазон'], [/дерилайф|дезонид/, 'дезонид'], [/локоид|гидрокортизон/, 'гидрокортизон'],
  [/лесетрин|ксизал|левоцетириз/, 'левоцетиризин'], [/цетрин|зиртек|зодак|(?<!лево)цетириз/, 'цетиризин'], [/лордес|эриус|дезлоратад/, 'дезлоратадин'], [/лоранекс|кларитин|(?<!дез)лоратад/, 'лоратадин'],
  [/супрастин|хлоропирамин/, 'хлоропирамин'], [/тавегил|клемастин/, 'клемастин'], [/биластин/, 'биластин'], [/телфаст|фексофенад/, 'фексофенадин'],
  [/такропик|протопик|такролимус/, 'такролимус'], [/элидел|пимекролимус/, 'пимекролимус'],
  [/изона|роаккутан|акнекутан|сотрет|изотретино/, 'изотретиноин'], [/ацитретин|неотигазон/, 'ацитретин'], [/метотрексат|методжект/, 'метотрексат'],
  [/клензит|дифферин|адаклин|адапален/, 'адапален'], [/базирон|бензоил/, 'бензоила'], [/скинорен|азелик|азелаин/, 'азелаиновая'], [/клинтопик|далацин|клиндамиц/, 'клиндамицин'],
  [/эрибенз|зинерит|эритромиц/, 'эритромицин'], [/доксилан|юнидокс|доксицикл/, 'доксициклин'], [/миномицин|миноциклин/, 'миноциклин'], [/азитромиц|сумамед|азитрокс/, 'азитромицин'],
  [/амоксиклав|аугментин|амоксицилл/, 'амоксициллин'], [/цефтриакс/, 'цефтриаксон'], [/трихопол|метр?огил|розамет|метронидаз/, 'метронидазол'], [/ивермект|солантра/, 'ивермектин'],
  [/текназол|орунгал|ирунин|итраконаз/, 'итраконазол'], [/тербизид|ламизил|экзифин|тербинаф/, 'тербинафин'], [/флюкостат|дифлюкан|флуконаз/, 'флуконазол'], [/клотримаз/, 'клотримазол'],
  [/низорал|кетоконаз/, 'кетоконазол'], [/экзодерил|нафтифин/, 'нафтифин'], [/зовиракс|ацикловир/, 'ацикловир'], [/валтрекс|валацикл/, 'валацикловир'], [/фамцикл/, 'фамцикловир'],
  [/плаквенил|гидроксихлорох/, 'гидроксихлорохин'], [/преднизолон(?!а)/, 'преднизолон'], [/дексаметазон/, 'дексаметазон'],
  [/дайвобет|ксамиол|дайвонекс|кальципотриол/, 'кальципотриол'], [/миноксид|регейн/, 'миноксидил'], [/бепантен|пантенол/, 'декспантенол'], [/бактробан|мупироц/, 'мупироцин'], [/фуцидин|фузид/, 'фузидовая'],
  [/ламира|витамин\s*[dд]|холекальц|аквадетрим/, 'холекальциферол'], [/альфа-липо|тиоктов|берлитион/, 'альфа-липоевая'], [/аевит/, 'витамин а + е'], [/пирацин|цинк(?!ов)/, 'цинк'],
  [/антрал/, 'антрал'], [/лактофильтрум/, 'лигнин'], [/полисорб/, 'кремния'], [/перметрин/, 'перметрин'],
];
/** Действующие вещества в названии (рус.): «Дермовейт (клобетазол 0,05%) крем» → клобетазол. */
export const innOf = (name: string): string[] => { const n = norm(name); return [...new Set(INN.filter(([re]) => re.test(n)).map(([, k]) => k))]; };

/** true — есть в стандарте МЗ, false — нет, null — протокола по диагнозу нет или строка пустая. */
export function inStandard(guides: Guideline[], icd: string, l: Pick<RxLine, 'name' | 'key' | 'top'>): boolean | null {
  const name = l.name.ru.trim();
  if (!guides.length || !name) return null;
  if (l.key?.startsWith('m:') && guides.some((g) => l.key!.startsWith(`m:${g.id}:`))) return true;
  if (icd.startsWith('L80') && stdOf(name)) return true;
  const inn = innOf(name);
  const has = (g: Guideline, k: string) => g.drugs.some((d) => d.g !== 'procedure' && norm(d.n).includes(k));
  if (inn.some((k) => guides.some((g) => has(g, k)))) return true;
  if (guides.some((g) => stdInGuide(g, { sec: l.top ? 'top' : 'drug', ru: name }))) return true;
  return !inn.length && guides.some((g) => drugInGuideline(g, name));
}

// ---------- подсказки при вводе препарата ----------
let catalog: RxLine[] | null = null;
/** Все препараты листов клиники (взрослые дозы) — для поиска по названию. */
export function clinicCatalog(today: string): RxLine[] {
  if (catalog) return catalog;
  const seen = new Map<string, RxLine>();
  for (const n of NOSOLOGIES) {
    if (n.key === 'empty') continue;
    for (const icd of n.forms ? n.forms.map((f) => f.icd?.[0] ?? n.icd[0]) : [n.icd[0]]) {
      for (const stage of (n.stages ?? ['prog']) as NosStage[]) {
        // у женщин и мужчин отличается только миноксидил (2% и 5%) — в поиске нужны оба
        for (const sex of ['M', 'F'] as const) for (const l of clinicSet(n.key, { age: null, sex, icd, stage, today })) if (!seen.has(rxName(l))) seen.set(rxName(l), l);
      }
    }
  }
  catalog = [...seen.values()];
  return catalog;
}

const starts = (name: string, q: string) => (name.startsWith(q) ? 0 : name.split(/[\s(,-]+/).some((w) => w.startsWith(q)) ? 1 : 2);
/** Поиск препарата: свои записи врачей, листы клиники, справочник, стандарты МЗ. Без повторов, лучшее совпадение первым. */
export function searchRx(q: string, own: RxLine[], guides: Guideline[] | null, today: string, limit = 7): RxLine[] {
  const s = norm(q);
  if (s.length < 2) return [];
  const out = new Map<string, { l: RxLine; r: number }>();
  const add = (l: RxLine, rank: number) => {
    const n = rxName(l);
    const uz = norm(l.name.uz ?? '');
    if (out.has(n) || !(n.includes(s) || uz.includes(s))) return;
    out.set(n, { l, r: starts(n, s) * 10 + rank });
  };
  own.forEach((l) => add(l, 0));
  clinicCatalog(today).forEach((l) => add(l, 1));
  const bare = (name: string, top: boolean) => outer({ id: '', ...(top ? { top } : {}), name: { ru: name }, how: { ru: '' }, term: { ru: '' } });
  DRUGS.filter((d) => d.route !== 'local_anesthetic').forEach((d) => add(bare(d.name.replace(/(\d)\.(\d)/g, '$1,$2'), d.route === 'topical'), 2));
  for (const g of guides ?? []) {
    for (const d of g.drugs) if (d.g !== 'procedure' && norm(d.n).includes(s)) add(bare(cap(d.n.replace(/\s+/g, ' ').trim()), d.g === 'topical'), 3);
  }
  return [...out.values()].sort((a, b) => a.r - b.r || a.l.name.ru.length - b.l.name.ru.length).slice(0, limit).map((x) => x.l);
}

/** Карточка препарата для проверки аллергии, беременности и взаимодействий — по торговому названию или веществу. */
export const drugCard = (name: string) => findDrug(name) ?? innOf(name).map((k) => findDrug(k)).find(Boolean);
