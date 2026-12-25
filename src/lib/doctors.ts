import { useEffect } from 'react';
import { createStore, useStore } from './store';
import { fetchDoctors, server } from './api';
import { DEFAULT_INVOICE_SETTINGS, type InvoiceDoctor } from '../data/invoice';

// Врачи клиники: один список для карты приёма, документов и счёта (правится в «Анализы / Счёт» → «Клиника и врачи»).

const KEY = 'dermemr-doctor';
const store = createStore<{ list: InvoiceDoctor[]; loaded: boolean }>({ list: DEFAULT_INVOICE_SETTINGS.doctors, loaded: false });

export const setDoctors = (list: InvoiceDoctor[]) => store.set((s) => { s.list = list; s.loaded = true; });

export async function loadDoctors(): Promise<InvoiceDoctor[]> {
  if (!store.get().loaded && server.online) {
    try { setDoctors(await fetchDoctors()); } catch { /* останется список по умолчанию */ }
  }
  return store.get().list;
}

export function useDoctors(): InvoiceDoctor[] {
  useEffect(() => { void loadDoctors(); }, []);
  return useStore(store, (s) => s.list);
}

export function rememberDoctor(id: string) {
  try { localStorage.setItem(KEY, id); } catch { /* ignore */ }
}

/** Врач, выбранный на этом компьютере в прошлый раз. */
export async function lastDoctor(): Promise<InvoiceDoctor | undefined> {
  let id = '';
  try { id = localStorage.getItem(KEY) ?? ''; } catch { /* ignore */ }
  return id ? (await loadDoctors()).find((d) => d.id === id) : undefined;
}
