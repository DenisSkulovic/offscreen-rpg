import { freePort as sharedFreePort } from '@offscreen/config/free-port';

/** A free port as the settings files and commands of these tests take it: as text. */
export async function freePort(): Promise<string> {
  return String(await sharedFreePort());
}
