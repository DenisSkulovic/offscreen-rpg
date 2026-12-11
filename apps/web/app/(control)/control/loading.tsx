import { ControlLoading } from '@offscreen/admin-web';

/** Shown while each Control page checks admission on the server, so it is never blank. */
export default function Loading() {
  return <ControlLoading />;
}
