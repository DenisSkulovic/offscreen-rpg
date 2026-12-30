// Reads, out of rendered objects, the in-cluster addresses that programs are given, and whether the
// rendered network rules let each program reach the one it was given.
import assert from 'node:assert/strict';

import {
  NAMESPACE,
  NETWORK_POLICY,
  SERVICE,
  type KubernetesObject,
  type LabelSelector,
  type NetworkRule,
} from './objects.ts';
import { containersOf, ofKind, podsOf, type NamedPod } from './render.ts';

function assertTcp(protocol: string | undefined, owner: string) {
  assert.equal(protocol ?? 'TCP', 'TCP', `${owner} has a port that is not TCP`);
}

/** A policy that names no direction holds for ingress, and for egress when it has such rules. */
function directionsOf({
  policyTypes,
  egress,
}: {
  readonly policyTypes: readonly string[];
  readonly egress: readonly unknown[];
}) {
  if (policyTypes.length > 0) {
    return policyTypes;
  }
  return egress.length > 0 ? ['Ingress', 'Egress'] : ['Ingress'];
}

/** A host and a port that one program is told to call. */
export interface GivenAddress {
  readonly caller: NamedPod;
  readonly host: string;
  readonly port: number;
}

const DEFAULT_PORTS: Readonly<Record<string, number>> = {
  'http:': 80,
  'https:': 443,
};

function hostAndPort(text: string) {
  if (text.includes('://')) {
    const url = URL.parse(text);
    if (!url) {
      return undefined;
    }
    const port =
      url.port === '' ? DEFAULT_PORTS[url.protocol] : Number(url.port);
    return port === undefined ? undefined : { host: url.hostname, port };
  }
  const [, host, port] = /^([a-z][a-z0-9.-]*):(\d+)$/.exec(text) ?? [];
  return host ? { host, port: Number(port) } : undefined;
}

/** A name that only the cluster resolves: a single label, `.svc`, or `<name>.<namespace>`. */
function isInCluster(host: string, namespaces: readonly string[]) {
  const [, second, ...rest] = host.split('.');
  if (second === undefined) {
    return host !== 'localhost';
  }
  return (
    /\.svc(\.cluster\.local)?$/.test(host) ||
    (rest.length === 0 && namespaces.includes(second))
  );
}

/**
 * The rendered objects, with the namespace that Helm gives those of a chart that names none: the
 * release's own.
 */
export class Network {
  private readonly objects: readonly KubernetesObject[];
  private readonly releaseNamespace: string;
  private readonly pods: readonly NamedPod[];
  private readonly namespaces: readonly string[];

  constructor(objects: readonly KubernetesObject[], releaseNamespace: string) {
    this.objects = objects;
    this.releaseNamespace = releaseNamespace;
    this.pods = podsOf(objects);
    this.namespaces = [
      releaseNamespace,
      ...ofKind(objects, NAMESPACE).map(({ metadata }) => metadata.name),
    ];
  }

  /** Every in-cluster address in an environment variable or an argument of any program. */
  // Not seen: an address that comes from a Secret, and a host that is given without a port.
  addresses(): GivenAddress[] {
    return this.pods.flatMap((caller) =>
      containersOf(caller.pod)
        .flatMap(({ env, command = [], args }) => [
          ...env.map(({ value }) => value ?? ''),
          ...command,
          ...args,
        ])
        .flatMap((text) => text.split(/[=,]/))
        .flatMap((text) => hostAndPort(text) ?? [])
        .filter(({ host }) => isInCluster(host, this.namespaces))
        .map((address) => ({ caller, ...address })),
    );
  }

  /** Why the caller cannot reach the address it was given; nothing where it can. */
  refusals({ caller, host, port }: GivenAddress): string[] {
    const told = `${caller.owner} is given ${host}:${String(port)}`;
    const [name, namespace = this.namespaceOf(caller.namespace)] =
      host.split('.');
    const service = ofKind(this.objects, SERVICE).find(
      ({ metadata }) =>
        metadata.name === name &&
        this.namespaceOf(metadata.namespace) === namespace,
    );
    const served = service?.spec.ports.find((entry) => entry.port === port);
    assertTcp(served?.protocol, `Service ${host}`);
    if (!service || !served) {
      return [`${told}, which no rendered Service serves`];
    }
    const targets = this.pods.filter(
      (pod) =>
        this.namespaceOf(pod.namespace) === namespace &&
        this.selects({ matchLabels: service.spec.selector }, pod.labels),
    );
    if (targets.length === 0) {
      return [`${told}, behind which no rendered Pod runs`];
    }
    return targets.flatMap((target) => {
      const targetPort = this.numberOf(target, served.targetPort ?? port);
      return [
        ...(this.admits('Egress', caller, target, target, targetPort)
          ? []
          : [`${told}, but its egress rules do not let it out`]),
        ...(this.admits('Ingress', target, caller, target, targetPort)
          ? []
          : [`${told}, but ${target.owner} does not admit it`]),
      ];
    });
  }

  private namespaceOf(namespace: string | undefined) {
    return namespace ?? this.releaseNamespace;
  }

  private numberOf(pod: NamedPod, port: number | string) {
    if (typeof port === 'number') {
      return port;
    }
    const named = containersOf(pod.pod)
      .flatMap(({ ports }) => ports)
      .find((entry) => entry.name === port);
    assert.ok(named?.containerPort, `${pod.owner} has no port ${port}`);
    return named.containerPort;
  }

  /**
   * Whether the policies on one side allow a connection to `port` of the target. A Pod that no
   * policy of that direction selects is open.
   */
  private admits(
    direction: 'Ingress' | 'Egress',
    selected: NamedPod,
    peer: NamedPod,
    target: NamedPod,
    port: number,
  ) {
    const rendered = ofKind(this.objects, NETWORK_POLICY);
    for (const { metadata, spec } of rendered) {
      for (const { ports = [] } of [...spec.ingress, ...spec.egress]) {
        for (const { protocol } of ports) {
          assertTcp(protocol, metadata.name);
        }
      }
    }
    const policies = rendered.filter(
      ({ metadata, spec }) =>
        this.namespaceOf(metadata.namespace) ===
          this.namespaceOf(selected.namespace) &&
        directionsOf(spec).includes(direction) &&
        this.selects(spec.podSelector, selected.labels),
    );
    const rules: NetworkRule[] = policies.flatMap(({ metadata, spec }) =>
      (direction === 'Ingress' ? spec.ingress : spec.egress).map((rule) => ({
        ...rule,
        namespace: this.namespaceOf(metadata.namespace),
      })),
    );
    return (
      policies.length === 0 ||
      rules.some(
        ({ from, to, ports, namespace = '' }) =>
          this.matchesPeer(from ?? to, peer, namespace) &&
          (!ports ||
            ports.some(
              (entry) =>
                entry.port === undefined ||
                this.numberOf(target, entry.port) === port,
            )),
      )
    );
  }

  private matchesPeer(
    peers: NetworkRule['from'],
    pod: NamedPod,
    policyNamespace: string,
  ) {
    const namespace = this.namespaceOf(pod.namespace);
    return (
      !peers ||
      peers.some(
        ({ namespaceSelector, podSelector }) =>
          (namespaceSelector
            ? this.selects(namespaceSelector, {
                'kubernetes.io/metadata.name': namespace,
              })
            : podSelector !== undefined && namespace === policyNamespace) &&
          (!podSelector || this.selects(podSelector, pod.labels)),
      )
    );
  }

  private selects(
    { matchLabels = {}, matchExpressions = [] }: LabelSelector,
    labels: Readonly<Record<string, string>>,
  ) {
    return (
      Object.entries(matchLabels).every(
        ([key, value]) => labels[key] === value,
      ) &&
      matchExpressions.every(({ key, operator, values }) => {
        assert.equal(operator, 'In', 'a selector these tests cannot judge');
        return values.includes(labels[key] ?? '');
      })
    );
  }
}
