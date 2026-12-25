import { db, saveDb } from './db';
import { HttpError, json, readJson, route } from './http';
import { audit, newId } from './security';
import { cleanInvoice, cleanSettings, DEFAULT_INVOICE_SETTINGS, invoiceTotal, upgradeSettings, type Invoice, type InvoiceSettings } from '../../src/data/invoice';

// Счета на оплату: консультации врачей, анализы и услуги прейскуранта. Номер счёта присваивает сервер.

const invoices = () => (db().invoices ??= []);
export const invoiceSettings = (): InvoiceSettings => {
  const s = db().invoiceSettings;
  return s ? upgradeSettings(s) : DEFAULT_INVOICE_SETTINGS;
};
const find = (id: string) => {
  const x = invoices().find((i) => i.id === id);
  if (!x) throw new HttpError(404, 'Счёт не найден');
  return x;
};
/** Номера не повторяются и после удаления счёта: храним последний выданный. */
const nextNumber = () => {
  const n = Math.max(db().invoiceSeq ?? 0, 0, ...invoices().map((i) => i.number)) + 1;
  db().invoiceSeq = n;
  return n;
};

export function registerInvoiceRoutes() {
  route('GET', '/api/v1/invoices', (_req, res) => {
    json(res, 200, { settings: invoiceSettings(), invoices: [...invoices()].sort((a, b) => b.number - a.number).slice(0, 50) });
  });

  route('GET', '/api/v1/invoices/:id', (req, res) => json(res, 200, find(req.params.id)));

  route('POST', '/api/v1/invoices', async (req, res) => {
    const b = cleanInvoice(await readJson(req));
    if (typeof b === 'string') throw new HttpError(422, b);
    const now = new Date().toISOString();
    const inv: Invoice = { id: newId('inv'), number: nextNumber(), ...b, total: invoiceTotal(b.items), clinic: { ...invoiceSettings().clinic }, createdAt: now, updatedAt: now };
    invoices().push(inv);
    saveDb();
    audit('CREATE_INVOICE', inv.id, req.ip);
    json(res, 201, inv);
  });

  route('PUT', '/api/v1/invoices/:id', async (req, res) => {
    const inv = find(req.params.id);
    const b = cleanInvoice(await readJson(req));
    if (typeof b === 'string') throw new HttpError(422, b);
    Object.assign(inv, b, { total: invoiceTotal(b.items), clinic: { ...invoiceSettings().clinic }, updatedAt: new Date().toISOString() });
    saveDb();
    audit('UPDATE_INVOICE', inv.id, req.ip);
    json(res, 200, inv);
  });

  route('DELETE', '/api/v1/invoices/:id', (req, res) => {
    const inv = find(req.params.id);
    db().invoiceSeq = Math.max(db().invoiceSeq ?? 0, inv.number);
    db().invoices = invoices().filter((x) => x.id !== inv.id);
    saveDb();
    audit('DELETE_INVOICE', inv.id, req.ip);
    json(res, 200, { ok: true });
  });

  route('PUT', '/api/v1/invoice-settings', async (req, res) => {
    const s = cleanSettings(await readJson(req));
    if (!s.doctors.length) throw new HttpError(422, 'Нужен хотя бы один врач');
    db().invoiceSettings = s;
    saveDb();
    audit('UPDATE_INVOICE_SETTINGS', 'clinic', req.ip);
    json(res, 200, s);
  });
}
