import type { Choice } from '../api/types.ts';
import { Eyebrow } from './Eyebrow.tsx';
import { Icon, isIconName } from './Icon.tsx';

/**
 * A row of pickable chips. Rendered as real radio inputs so a keyboard and a
 * screen reader get arrow-key group behaviour for free rather than from
 * hand-rolled ARIA (DESIGN.md section: compose primitives, don't reinvent).
 */
export function ChoiceRow<T extends string>({
  label,
  name,
  choices,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  name: string;
  choices: Choice<T>[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="mb-2">
        <Eyebrow>{label}</Eyebrow>
      </legend>
      {/*
        Swipeable strip on a phone, wrapped rows from tablet up. The scrollbar is
        hidden for the touch case, which leaves a mouse with no way to reach the
        overflow — so on wider screens the chips wrap instead of scrolling.
      */}
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-x-visible">
        {choices.map((choice) => {
          const selected = choice.id === value;
          return (
            <label
              key={choice.id}
              className={[
                'group relative flex shrink-0 cursor-pointer items-center gap-2 rounded-md border-2 px-3 py-2 transition-colors duration-150',
                'has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
                selected
                  ? 'border-accent bg-accent-wash text-accent-deep'
                  : 'border-ink-faint text-ink-soft hover:border-ink-soft/60',
                disabled ? 'cursor-not-allowed opacity-45' : '',
              ].join(' ')}
            >
              <input
                type="radio"
                name={name}
                value={choice.id}
                checked={selected}
                onChange={() => onChange(choice.id)}
                className="sr-only"
              />
              {isIconName(choice.icon) ? (
                <Icon name={choice.icon} className="size-5 shrink-0" strokeWidth={2.2} />
              ) : null}
              <span className="flex flex-col leading-tight">
                <span className="font-display text-base font-bold whitespace-nowrap">
                  {choice.label}
                </span>
                <span className="text-xs whitespace-nowrap opacity-80">{choice.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
