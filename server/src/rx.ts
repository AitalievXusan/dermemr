import { db, saveDb } from './db';
import { HttpError, json, readJson, route } from './http';
import { invoiceSettings } from './invoices';
import { audit, newId } from './security';
import { cleanRx, cleanRxTemplate, ownLines, rxBrief, type RxInput, type RxSheet, type RxTemplate } from '../../src/data/rx';

// Быстрые назначения: лист с лекарствами и рекомендациями без полного приёма. Номер листа присваивает сервер.

const sheets = () => (db().rxSheets ??= []);
const templates = () => (db().rxTemplates ??= []);
const find = (id: string) => {
  const x = sheets().find((s) => s.id === id);
  if (!x) throw new HttpError(404, 'Лист назначений не найден');
  return x;
};
/** Номера не повторяются и после удаления листа: храним последний выданный. */
const nextNumber = () => {
  const n = Math.max(db().rxSeq ?? 0, 0, ...sheets().map((s) => s.number)) + 1;
  db().rxSeq = n;
  return n;
};
/** Имя и специальность врача — из списка клиники; врача, которого в списке уже нет, оставляем как был. */
const withDoctor = (b: RxInput): RxInput => {
  const d = invoiceSettings().doctors.find((x) => x.id === b.doctor.id);
  return d ? { ...b, doctor: { id: d.id, name: d.name, title: d.title, titleUz: d.titleUz } } : b;
};
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

export function registerRxRoutes() {
  // Главный экран раздела: последние листы (кратко), свои шаблоны и препараты, которые врачи вписывали сами
  route('GET', '/api/v1/rx-sheets', (req, res) => {
    const patient = req.query.get('patient');
    if (patient) {
      const mine = sheets().filter((s) => s.patient.id === patient);
      return json(res, 200, { sheets: mine.sort((a, b) => b.number - a.number).slice(0, 5).map(rxBrief), templates: [], own: [] });
    }
    json(res, 200, {
      sheets: [...sheets()].sort((a, b) => b.number - a.number).slice(0, 50).map(rxBrief),
      templates: [...templates()].sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
      own: ownLines(sheets().slice(-300), templates()),
    });
  });

  route('GET', '/api/v1/rx-sheets/:id', (req, res) => json(res, 200, find(req.params.id)));

  route('POST', '/api/v1/rx-sheets', async (req, res) => {
    const b = cleanRx(await readJson(req));
    if (typeof b === 'string') throw new HttpError(422, b);
    const now = new Date().toISOString();
    const s: RxSheet = { id: newId('rx'), number: nextNumber(), ...withDoctor(b), clinic: { ...invoiceSettings().clinic }, createdAt: now, updatedAt: now };
    sheets().push(s);
    saveDb();
    audit('CREATE_RX_SHEET', s.id, req.ip);
    json(res, 201, s);
  });

  route('PUT', '/api/v1/rx-sheets/:id', async (req, res) => {
    const s = find(req.params.id);
    const b = cleanRx(await readJson(req));
    if (typeof b === 'string') throw new HttpError(422, b);
    Object.assign(s, withDoctor(b), { clinic: { ...invoiceSettings().clinic }, updatedAt: new Date().toISOString() });
    saveDb();
    audit('UPDATE_RX_SHEET', s.id, req.ip);
    json(res, 200, s);
  });

  route('DELETE', '/api/v1/rx-sheets/:id', (req, res) => {
    const s = find(req.params.id);
    db().rxSeq = Math.max(db().rxSeq ?? 0, s.number);
    db().rxSheets = sheets().filter((x) => x.id !== s.id);
    saveDb();
    audit('DELETE_RX_SHEET', s.id, req.ip);
    json(res, 200, { ok: true });
  });

  // Свои шаблоны: то же название — шаблон обновляется
  route('POST', '/api/v1/rx-templates', async (req, res) => {
    const b = cleanRxTemplate(await readJson(req));
    if (typeof b === 'string') throw new HttpError(422, b);
    const old = templates().find((t) => norm(t.name) === norm(b.name));
    if (!old && templates().length >= 200) throw new HttpError(422, 'Шаблонов уже 200: удалите ненужные');
    const t: RxTemplate = { id: old?.id ?? newId('rt'), ...b, savedAt: new Date().toISOString() };
    db().rxTemplates = [...templates().filter((x) => x.id !== t.id), t];
    saveDb();
    audit('SAVE_RX_TEMPLATE', t.id, req.ip);
    json(res, 200, t);
  });

  route('DELETE', '/api/v1/rx-templates/:id', (req, res) => {
    db().rxTemplates = templates().filter((x) => x.id !== req.params.id);
    saveDb();
    audit('DELETE_RX_TEMPLATE', req.params.id, req.ip);
    json(res, 200, { ok: true });
  });
}
