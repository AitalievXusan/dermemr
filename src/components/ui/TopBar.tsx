import { useEffect } from 'react';
import { logout, server } from '../../lib/api';
import { useHash } from '../../lib/router';
import { useT } from '../../lib/i18n';
import { setTheme, useUi } from '../../state';
import { Brand } from './Brand';
import { LangSwitch } from './Flags';
import { Icon } from './Icon';

const NAV = [
  { href: '#/', label: 'Очередь', match: (h: string) => h === '' || h === '#/' || h.startsWith('#/encounter') },
  { href: '#/rx', label: 'Быстрые назначения', match: (h: string) => h.startsWith('#/rx') },
  { href: '#/invoice', label: 'Анализы / Счёт', match: (h: string) => h.startsWith('#/invoice') },
  { href: '#/cashier', label: 'Касса', match: (h: string) => h.startsWith('#/cashier') },
  { href: '#/day-hospital', label: 'Дневной стационар', match: (h: string) => h.startsWith('#/day-hospital') },
  { href: '#/portal', label: 'Личный кабинет', match: (h: string) => h.startsWith('#/portal') },
];

/** Светлая / тёмная тема — одна кнопка. */
export function ThemeButton() {
  const theme = useUi((s) => s.theme);
  const t = useT();
  const label = theme === 'dark' ? t('Светлая тема') : t('Тёмная тема');
  return (
    <button type="button" className="bar-btn" title={label} aria-label={label} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
    </button>
  );
}

/** Верхнее меню клиники: логотип и разделы на фирменной тёмной полосе. */
export function TopBar({ title }: { title: string }) {
  const hash = useHash();
  const t = useT();
  useEffect(() => {
    document.title = `${title} — Dermaclinic`;
  }, [title]);
  return (
    <header className="topbar">
      <a className="topbar__brand" href="#/" aria-label={`Dermaclinic: ${t('Очередь')}`}><Brand /></a>
      <nav className="topbar__nav" aria-label={t('Разделы')}>
        {NAV.map((n) => <a key={n.href} href={n.href} aria-current={n.match(hash) ? 'page' : undefined}>{t(n.label)}</a>)}
      </nav>
      <span className="topbar__title" />
      <LangSwitch />
      <ThemeButton />
      {server.config?.auth && (
        <button type="button" className="bar-btn" title={t('Выйти')} aria-label={t('Выйти')} onClick={() => void logout()}><Icon name="logOut" size={18} /></button>
      )}
    </header>
  );
}
