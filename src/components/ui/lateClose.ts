import { useEffect, useRef } from 'react';

/** Подсказки закрываются чуть позже ухода из поля, чтобы сработал щелчок по строке. Если в поле вернулись раньше — остаются. */
export function useLateClose(close: () => void) {
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const stay = () => window.clearTimeout(timer.current);
  return { stay, later: () => { stay(); timer.current = window.setTimeout(close, 150); } };
}
