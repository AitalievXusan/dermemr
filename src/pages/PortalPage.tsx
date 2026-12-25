import { useEffect, useState } from 'react';
import { fetchPatients, fetchPortal, type PortalData } from '../lib/api';
import { navigate } from '../lib/router';
import { dateRu } from '../lib/format';
import { Icon } from '../components/ui/Icon';
import { TopBar } from '../components/ui/TopBar';
import { tr } from '../lib/i18n';

/** Демо Личного кабинета пациента: опубликованные документы и назначения. */
export function PortalPage({ patientId }: { patientId: string | null }) {
  const [patients, setPatients] = useState<{ id: string; fullName: string; cardNumber: string }[]>([]);
  const [data, setData] = useState<PortalData | null>(null);

  useEffect(() => { void fetchPatients().then(setPatients); }, []);
  useEffect(() => {
    setData(null);
    if (patientId) void fetchPortal(patientId).then(setData);
  }, [patientId]);

  return (
    <div className="page">
      <TopBar title={tr('Личный кабинет пациента')} />
      <div className="page__body portal">
        <h1 className="page-title">{tr('Личный кабинет пациента')}</h1>
        <p className="page-lead">{tr('Так пациент видит свои документы. Врач публикует их кнопкой «Личный кабинет» в окне «Документы и печать».')}</p>
        <label className="field">
          <span className="field__label">{tr('Пациент')}</span>
          <select className="select" value={patientId ?? ''} onChange={(e) => navigate(`/portal/${e.target.value}`)}>
            <option value="">{tr('Выберите пациента…')}</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.fullName} · {p.cardNumber}</option>)}
          </select>
        </label>
        {data && !data.records.length && <p className="muted">{tr('У этого пациента пока нет опубликованных документов.')}</p>}
        {data?.records.map((r) => (
          <article key={r.encounterId + r.publishedAt} className="panel">
            <div className="panel__head">
              <h2 className="panel__title">{tr('Приём дерматолога')}, {dateRu(r.publishedAt)}</h2>
            </div>
            <p className="portal__dx">{r.diagnosis}</p>
            <ul className="portal__docs">
              {r.documents.map((d) => (
                <li key={d.id}>
                  <a className="btn btn--outline btn--sm" href={d.url} target="_blank" rel="noreferrer">
                    <Icon name="fileText" /> {d.title} <span className="muted mono">{d.format.toUpperCase()}</span>
                  </a>
                </li>
              ))}
            </ul>
            {r.prescribed.length > 0 && <p className="muted">{tr('Сдать до визита')}: {r.prescribed.join('; ')}</p>}
            {r.followUpDays ? <p className="muted">{tr('Контрольный визит через {n} дн.', { n: r.followUpDays })}</p> : null}
          </article>
        ))}
      </div>
    </div>
  );
}
