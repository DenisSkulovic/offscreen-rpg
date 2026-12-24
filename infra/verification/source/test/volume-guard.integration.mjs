import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

import { confinedPath } from '../../confined-path.fixture.mjs';

const VERIFY_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const REPO_ROOT = join(VERIFY_ROOT, '../..');
const RELEASE_CLUSTER = join(REPO_ROOT, 'infra/clusters/kind/release');
const LIB_SH = join(RELEASE_CLUSTER, 'lib.sh');

const GUARDED_SCRIPTS = [
  join(REPO_ROOT, 'infra/platform/postgres/release-install.mjs'),
  join(VERIFY_ROOT, 'smoke/postgres/smoke.sh'),
];

const bash = (args, env) => spawnSync('bash', args, { encoding: 'utf8', env });

/**
 * Runs the release smoke test against a scripted cluster in which the second fixture cannot be created.
 * @param {{ occupied?: boolean, replaced?: boolean }} options `occupied`: a fixture's Pod is there
 *   beforehand; `replaced`: the Pod the script made is another one by the time it cleans up.
 */
function runReleaseSmoke({ occupied = false, replaced = false }) {
  const { root, env } = confinedPath((dir) => ({
    kind: `[[ "$*" == "get clusters" ]] || exit 2
echo offscreen-release`,
    docker: `case "$*" in
  "volume ls"*) ;;
  ps*) echo "offscreen-release-control-plane 127.0.0.1:6443->6443/tcp" ;;
  *) exit 2 ;;
esac`,
    kubectl: `joined="$*"
case "$joined" in
  *"get-contexts"*) echo kind-offscreen-release ;;
  *"delete "*) echo "$joined" >>"${dir}/deletes" ;;
  *jsonpath*offscreen*lab*) echo disposable ;;
  *"get namespace lab-"*) echo "namespace/lab" ;;
  *"get pod dns-probe"*ignore-not-found*) ${occupied ? 'echo pod/dns-probe' : ':'} ;;
  *"get "*ignore-not-found*) ;;
  *" create "*cross-namespace.yaml*) ;;
  *" create "*dns.yaml*) exit 1 ;;
  *"get pod probe-server"*metadata.uid*)
    if [[ -e "${dir}/uid-read" ]]; then echo ${replaced ? 'uid-of-another' : 'uid-probe-server'}
    else echo uid-probe-server; : >"${dir}/uid-read"; fi ;;
  *"get service probe"*metadata.uid*) echo uid-probe-svc ;;
  *"wait "*) ;;
  *) echo "unexpected kubectl: $joined" >&2; exit 2 ;;
esac`,
  }));
  const result = bash([join(VERIFY_ROOT, 'smoke/release.sh')], env);
  const deletes = join(root, 'deletes');
  return {
    result,
    deletes: existsSync(deletes)
      ? readFileSync(deletes, 'utf8')
          .trim()
          .split('\n')
          .map((line) => line.replace(/^.* delete /u, ''))
      : [],
  };
}

describe('volume guard', () => {
  test('disappearing unrelated volume fails assert_no_volume_loss', () => {
    const { root, env } = confinedPath();
    const [before, after] = [join(root, 'before'), join(root, 'after')];
    const own = 'kind-offscreen-release-control-plane\n';
    writeFileSync(before, `${own}some-other-volume\n`);
    writeFileSync(after, own);
    const result = bash(
      [
        '-c',
        `source "${LIB_SH}"; assert_no_volume_loss "${before}" "${after}"`,
      ],
      env,
    );
    assert.notEqual(result.status, 0);
    assert.match(
      result.stderr,
      /Refusing to continue: existing Docker volumes disappeared/,
    );
    assert.match(result.stderr, /some-other-volume/);
  });

  test('destroy.sh exits before probes when confirmation is missing or wrong', () => {
    const { root, env } = confinedPath((dir) =>
      Object.fromEntries(
        ['kind', 'docker', 'kubectl'].map((name) => [
          name,
          `echo "${name} $*" >>"${dir}/calls"`,
        ]),
      ),
    );
    const destroySh = join(RELEASE_CLUSTER, 'destroy.sh');
    for (const [args, why] of [
      [[], /exactly one confirmation/],
      [['offscreen-release'], /confirmation must be exactly/],
    ]) {
      const result = bash([destroySh, ...args], env);
      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, why);
      assert.ok(!existsSync(join(root, 'calls')));
    }
  });

  test('only volumes with the exact kind cluster label count as the cluster’s, and every other one must remain', () => {
    const { root, env } = confinedPath(() => ({
      docker: `case "$*" in
  "volume ls -q") printf '%s\n' foreign-volume kind-owned-volume ;;
  "volume inspect "*kind-owned-volume) echo offscreen-release ;;
  "volume inspect "*foreign-volume) echo another-cluster ;;
  *) exit 2 ;;
esac`,
    }));
    const listed = join(root, 'cluster-volumes');
    const result = bash(
      ['-c', `source "${LIB_SH}"; cluster_volume_names "${listed}"`],
      env,
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(listed, 'utf8'), 'kind-owned-volume\n');

    // After the cluster is gone, only its own volume may be gone with it.
    const before = join(root, 'before');
    writeFileSync(before, 'foreign-volume\nkind-owned-volume\n');
    for (const [remaining, status] of [
      ['foreign-volume\n', 0],
      ['kind-owned-volume\n', 1],
    ]) {
      const after = join(root, 'after');
      writeFileSync(after, remaining);
      const checked = bash(
        [
          '-c',
          `source "${LIB_SH}"; assert_volumes_outside_cluster_remain "${before}" "${listed}" "${after}"`,
        ],
        env,
      );
      assert.equal(checked.status, status, checked.stderr);
    }
  });

  test('release smoke early preflight refusal performs zero kubectl deletes', () => {
    const { result, deletes } = runReleaseSmoke({ occupied: true });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /preflight conflict/);
    assert.deepEqual(deletes, []);
  });

  test('release smoke partial create cleanup deletes only recorded objects', () => {
    const { result, deletes } = runReleaseSmoke({});
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DNS probe create failed/);
    assert.deepEqual(deletes, [
      'pod probe-server --wait=true',
      'service probe',
    ]);
  });

  test('release smoke cleanup skips same-name replacement when uid mismatches', () => {
    const { result, deletes } = runReleaseSmoke({ replaced: true });
    assert.match(result.stderr, /Retaining foreign pod\/probe-server/);
    assert.deepEqual(deletes, ['service probe']);
  });

  test('guarded lab scripts no longer require legacy Compose volume inspect', () => {
    const legacy =
      /docker volume inspect offscreen-rpg_(postgres|temporal)-data/;
    for (const scriptPath of GUARDED_SCRIPTS) {
      const body = readFileSync(scriptPath, 'utf8');
      const label = scriptPath.startsWith(REPO_ROOT)
        ? scriptPath.slice(REPO_ROOT.length + 1)
        : scriptPath.slice(VERIFY_ROOT.length + 1);
      assert.doesNotMatch(
        body,
        legacy,
        `${label} still inspects a legacy Compose volume`,
      );
      assert.match(
        body,
        /volume_guard_begin/,
        `${label} must call volume_guard_begin`,
      );
      assert.match(
        body,
        /volume_guard_end/,
        `${label} must call volume_guard_end`,
      );
    }
  });
});
