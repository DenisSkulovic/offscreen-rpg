import {
  Coins,
  Eye,
  Footprints,
  Hammer,
  MessageCircle,
  Moon,
  Search,
  Swords,
} from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from 'cn';

const SIGNS = {
  combat: Swords,
  talk: MessageCircle,
  trade: Coins,
  travel: Footprints,
  search: Search,
  mystery: Eye,
  rest: Moon,
  craft: Hammer,
};

/** What makes a part stand out; `theme.css` draws the tone and the glow (DS-72 to DS-80). */
interface ToneProps {
  tone?:
    | 'plain'
    | 'red'
    | 'amber'
    | 'green'
    | 'teal'
    | 'blue'
    | 'violet'
    | undefined;
  glow?: boolean | undefined;
  sign?: keyof typeof SIGNS | undefined;
}

function toneAttributes({ tone, glow }: ToneProps) {
  return { 'data-tone': tone, 'data-glow': glow ? '' : undefined };
}

/** Only repeats what the words say, so no one is told of it (DS-76). */
function Sign({ name }: { name: keyof typeof SIGNS }) {
  const Icon = SIGNS[name];
  return <Icon data-slot="sign" aria-hidden="true" />;
}

/** A text in a tone that cannot be pressed (DS-73). */
function TonedItem({
  tone,
  glow,
  sign,
  className,
  children,
  ...props
}: ComponentProps<'div'> & ToneProps) {
  return (
    <div
      data-slot="toned-item"
      {...toneAttributes({ tone, glow })}
      className={cn(
        'flex items-center gap-2 rounded-lg px-4 py-2 text-sm wrap-anywhere [&>svg]:size-4 [&>svg]:shrink-0',
        className,
      )}
      {...props}
    >
      {sign && <Sign name={sign} />}
      <span className="min-w-0">{children}</span>
    </div>
  );
}

export { Sign, TonedItem, toneAttributes, type ToneProps };
