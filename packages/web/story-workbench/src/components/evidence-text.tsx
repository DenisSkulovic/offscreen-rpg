import { Badge } from '@offscreen/design-system';
import type { Attempt } from '../attempts';

interface EvidenceTextProps {
  text: string;
  content: Attempt['calls'][number]['inputContent'];
}

/** Recorded text, always literal (SWB-14). Withheld and unreadable text are named (SWB-12). */
export function EvidenceText({ text, content }: EvidenceTextProps) {
  return content === 'present' ? (
    <pre dir="auto" className="whitespace-pre-wrap">
      {text}
    </pre>
  ) : (
    <Badge variant="outline">{content}</Badge>
  );
}
