// Node-side: rebuild process-local bindings from a manifest in any process (CAP §3, WIV-M06).
// E1 trust rule: the manifest is data a Workflow carried; it is accepted only when it is identical
// to the assembly of the trusted, code-owned inputs. Digest-bound admission for real namespaces is
// owned by durable-agent-execution.
import {
  assembleAgent,
  type AgentBindings,
  type AssembleInput,
  type AssemblyRefusal,
} from './assemble.js';
import { validateManifest, type AgentManifest } from './manifest.js';

export type ResolveRefusal =
  AssemblyRefusal | 'invalid-manifest' | 'manifest-mismatch';
export type ResolveResult =
  | { ok: true; manifest: AgentManifest; bindings: AgentBindings }
  | { ok: false; code: ResolveRefusal; detail: string };

/** `trusted` is the code-owned input the Activity rebuilds from, with the current admitted scope. */
export function resolveBindings(
  manifest: unknown,
  trusted: AssembleInput,
): ResolveResult {
  // 1. Structurally validate the carried manifest; malformed data never reaches the comparison.
  const carried = validateManifest(manifest);
  if (!carried.ok) {
    return {
      ok: false,
      code: 'invalid-manifest',
      detail: `${carried.code}:${carried.detail}`,
    };
  }

  // 2. Rebuild from trusted code; a current refusal (e.g. a revoked attachment) stops the Activity.
  const rebuilt = assembleAgent(trusted);
  if (!rebuilt.ok) {
    return rebuilt;
  }

  // 3. Both sides are normalized with a fixed key order, so canonical JSON equality is identity.
  if (JSON.stringify(carried.manifest) !== JSON.stringify(rebuilt.manifest)) {
    return {
      ok: false,
      code: 'manifest-mismatch',
      detail: 'manifest differs from trusted assembly',
    };
  }
  return { ok: true, manifest: rebuilt.manifest, bindings: rebuilt.bindings };
}
