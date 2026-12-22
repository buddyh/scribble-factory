/**
 * The one pill shape the system permits (DESIGN.md section 4), and the only
 * place the full palette appears at a readable size — the two supporting crayon
 * inks otherwise live only inside the generating sequence.
 *
 * Purely decorative, so it is hidden from assistive tech and from print.
 */
const CRAYONS: { color: string; width: string }[] = [
  { color: 'bg-accent', width: 'w-16' },
  { color: 'bg-crayon-teal', width: 'w-11' },
  { color: 'bg-crayon-marigold', width: 'w-14' },
];

export function CrayonStrip(): React.ReactElement {
  return (
    <div aria-hidden="true" data-print="hide" className="flex items-center gap-2">
      {CRAYONS.map((crayon) => (
        <span
          key={crayon.color}
          className={`h-2 rounded-full ${crayon.color} ${crayon.width}`}
        />
      ))}
    </div>
  );
}
