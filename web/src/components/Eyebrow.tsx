import { WobbleRule } from './Icon.tsx';

/**
 * The signature type move from DESIGN.md section 3: a tiny uppercase mono label
 * sitting over a hand-drawn underline.
 */
export function Eyebrow({
  children,
  tone = 'ink',
}: {
  children: React.ReactNode;
  tone?: 'ink' | 'accent' | 'desk';
}): React.ReactElement {
  const color =
    tone === 'accent' ? 'text-accent-deep' : tone === 'desk' ? 'text-on-desk-soft' : 'text-ink-soft';

  return (
    <span className={`inline-flex flex-col items-start gap-1 ${color}`}>
      <span className="eyebrow">{children}</span>
      <WobbleRule className="h-[5px] w-full opacity-45" />
    </span>
  );
}
