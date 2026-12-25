import { useLayoutEffect, useRef } from 'react';

const NATIVE = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');

/**
 * Поле в одну строку, которое само становится выше, если текст не помещается:
 * длинное название препарата видно целиком, а не до края клетки. Enter не добавляет перенос.
 */
export function GrowText({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (NATIVE || !el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref} rows={1} className="input grow" aria-label={label} value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
    />
  );
}
