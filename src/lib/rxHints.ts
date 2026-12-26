import { checkDrug } from './cdss';
import { isIsotretinoin } from '../data/dayHospital';
import { SKIN, type RxLine } from '../data/rx';
import { drugCard, innOf } from '../data/rxSets';
import type { Patient } from '../types';
import type { RxPatient } from './rxDraft';

// Подсказки врачу к строкам листа. Видны только на экране, на печать не идут.

export interface RxHint { level: 'danger' | 'warn' | 'info'; ru: string; uz: string }
const h = (level: RxHint['level'], ru: string, uz: string): RxHint => ({ level, ru, uz });

/** Полных лет на дату листа. */
export function ageAt(birthDate: string, date: string): number | null {
  const b = birthDate.split('-').map(Number);
  const d = date.split('-').map(Number);
  if (b.length !== 3 || d.length !== 3 || !b[0] || b[0] < 1900) return null;
  const n = d[0] - b[0] - (d[1] < b[1] || (d[1] === b[1] && d[2] < b[2]) ? 1 : 0);
  return n >= 0 && n < 130 ? n : null;
}

/** Общий с картой приёма контроль: аллергия, беременность, несовместимость. Сообщения переводятся здесь. */
function cdss(lines: RxLine[], i: number, p: RxPatient): RxHint[] {
  const name = lines[i].name.ru;
  const card = drugCard(name);
  const patient = { allergies: p.allergies ?? [], isPregnantOrLactating: !!p.pregnant, sex: p.sex || 'M' } as unknown as Patient;
  // торговое название («Изона») проверяется как действующее вещество («Изотретиноин»)
  const as = card?.name ?? name;
  const others = lines.slice(0, i).map((l) => drugCard(l.name.ru)?.name ?? '').filter(Boolean); // о паре препаратов предупреждаем один раз, у нижнего
  const out: RxHint[] = [];
  for (const a of checkDrug(as, patient, others)) {
    if (a.title === 'Аллергия в анамнезе') {
      const what = a.message.match(/«([^»]+)»/)?.[1] ?? '';
      out.push(h('danger', `У пациента аллергия: ${what}.`, `Беморда аллергия бор: ${what}.`));
    } else if (a.title === 'Беременность / лактация') out.push(h('danger', 'Пациентка беременна или кормит: препарат противопоказан.', 'Бемор ҳомиладор ёки эмизикли: дори мумкин эмас.'));
    else if (a.title.startsWith('Взаимодействие')) out.push(h(a.level === 'BLOCKING_ALERT' ? 'danger' : 'warn', a.message, a.message));
  }
  // аллергия может быть записана торговым названием, которого нет в справочнике
  if (card && !out.some((x) => x.level === 'danger')) for (const al of checkDrug(name, { ...patient, isPregnantOrLactating: false } as Patient)) if (al.title === 'Аллергия в анамнезе') { const what = al.message.match(/«([^»]+)»/)?.[1] ?? ''; out.push(h('danger', `У пациента аллергия: ${what}.`, `Беморда аллергия бор: ${what}.`)); break; }
  return out;
}

export function rxHints(lines: RxLine[], i: number, p: RxPatient, age: number | null): RxHint[] {
  const l = lines[i];
  const n = `${l.name.ru} ${l.name.uz ?? ''}`.toLowerCase();
  if (!l.name.ru.trim()) return [];
  const out = cdss(lines, i, p);
  const minor = age !== null && age < 18;
  const oral = !SKIN.test(l.name.ru) && !l.top;

  // одно и то же вещество дважды: «Ламира» и «Витамин D», «Дермовейт» и «Клобетазол»
  const mine = innOf(l.name.ru);
  const twin = lines.findIndex((x, k) => k < i && (innOf(x.name.ru).some((v) => mine.includes(v)) || x.name.ru.trim().toLowerCase() === l.name.ru.trim().toLowerCase()));
  if (twin >= 0) out.push(h('warn', `То же вещество уже есть в строке ${twin + 1}.`, `Шу модда ${twin + 1}-қаторда бор.`));

  if (isIsotretinoin(n) && p.sex !== 'M') out.push(h('warn', 'Перед началом — отрицательный тест на ХГЧ и две формы контрацепции.', 'Бошлашдан олдин — ХГЧ тести манфий ва контрацепциянинг икки усули.'));
  if (oral && /доксилан|юнидокс|доксицикл/.test(n) && age !== null && age < 8) out.push(h('warn', 'Доксициклин детям до 8 лет не назначается.', 'Доксициклин 8 ёшгача болаларга тайинланмайди.'));
  if (/дерм[оа]вейт|клобетазол/.test(n) && minor) out.push(h('warn', 'Сильный гормон: детям — с осторожностью, коротким курсом; не на лицо и складки.', 'Кучли гормон: болаларга — эҳтиёткорлик билан, қисқа курс; юз ва бурмаларга эмас.'));
  if (minor && /такропик|протопик|такролимус/.test(n) && /0[,.]1\s*%/.test(n)) out.push(h('warn', 'Детям по протоколу МЗ — Такропик 0,03%. Мазь 0,1% — только взрослым.', 'ССВ протоколи бўйича болаларга — Такропик 0,03%. 0,1% малҳам — фақат катталарга.'));
  if (minor && /epta|эпта/.test(n) && /vtlg/.test(n)) out.push(h('warn', 'EPTA VTLG по протоколу МЗ — с 18 лет.', 'EPTA VTLG ССВ протоколи бўйича — 18 ёшдан.'));
  if (/миноксид[а-я]*\s*5\s*%/.test(n) && p.sex === 'F') out.push(h('warn', 'Женщинам обычно назначают 2% — проверьте.', 'Аёлларга одатда 2% тайинланади — текширинг.'));
  if (age !== null && age < 12 && /азитромиц|ацикловир|доксилан|трихопол|метр?огил|метронидаз|текназол|итраконаз|тербинаф|флуконаз/.test(n) && oral) out.push(h('warn', 'Ребёнку доза по массе тела — проверьте.', 'Болага доза тана вазнига кўра — текширинг.'));
  // беременность у женщины, данных о которой в карте нет: напоминание к препаратам с тератогенным действием внутрь
  const card = drugCard(l.name.ru);
  if (oral && card?.teratogenic && card.route === 'systemic' && !isIsotretinoin(n) && !p.pregnant && p.sex !== 'M' && (age === null || (age >= 12 && age <= 55))) {
    out.push(h('info', 'При беременности противопоказан.', 'Ҳомиладорликда мумкин эмас.'));
  }
  return out;
}
