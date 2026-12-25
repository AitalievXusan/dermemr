/** Логотип клиники для тёмной шапки: знак и надпись, как в фирменном бланке. */
export function Brand({ size = 34 }: { size?: number }) {
  return (
    <span className="brand">
      <img src={`${import.meta.env.BASE_URL}brand/logo-mark-small.png`} alt="" height={size} width={Math.round(size * 0.945)} />
      <span className="brand__name"><b>DERMA</b>CLINIC</span>
    </span>
  );
}
