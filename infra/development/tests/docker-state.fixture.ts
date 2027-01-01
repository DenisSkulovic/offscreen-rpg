// What the stand-in for Docker answers in the launcher tests: the containers, volumes and networks
// of a checkout as Docker reports them. A test changes one thing in it.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface Labelled {
  labels: Record<string, string>;
}

interface NamedResource extends Labelled {
  name: string;
}

interface Mount {
  Type: string;
  Destination: string;
  Name?: string;
  Source?: string;
  RW?: boolean;
}

interface ContainerState extends Labelled {
  ports: Record<string, { HostIp: string; HostPort: string }[]>;
  mounts: Mount[];
  networks: Record<string, object>;
  status: string;
  health: { Status: string };
}

/** One service. `null` makes that question of Docker fail. */
export interface ServiceState {
  /** The container IDs that Docker finds by label and by name, one on a line. */
  byLabel: string | null;
  byName: string | null;
  container: ContainerState;
  /** When the container was last started, as Docker writes it. */
  started: string;
  volume?: NamedResource;
  network?: NamedResource;
}

export const SERVICES = [
  'postgres',
  'redis',
  'rabbitmq',
  'temporal',
  'temporal-relay',
  'objects',
] as const;

export type ServiceName = (typeof SERVICES)[number];

/** The members of a group that Compose runs as one: their status, or whose directory made them. */
export interface GroupState {
  status: Record<string, string>;
  directory: string;
}

export interface DockerState extends Record<ServiceName, ServiceState> {
  /** The endpoint of the Docker context. */
  engine: string | null;
  volumes: string | null;
  networks: string | null;
  /** The published address of PostgreSQL. */
  databaseAddress: string;
  /** Docker does not answer: only the client's own settings can still be read. */
  stopped?: boolean;
  observability: GroupState;
  phoenix: GroupState;
}

export interface Checkout {
  readonly tree: string;
  readonly project: string;
}

export const DATABASE_PORT = '15432';

/** The ports with which the tests set each optional service up. */
export const SERVICE_PORTS = {
  redis: ['16379'],
  rabbitmq: ['15672', '25672'],
  temporal: ['17233', '18233'],
  objects: ['18333'],
  observability: ['24317', '23000'],
  phoenix: ['16006'],
} as const;

/** The container's ID for each service. */
export const ID: Readonly<Record<ServiceName, string>> = {
  postgres: 'a'.repeat(12),
  redis: 'b'.repeat(12),
  rabbitmq: 'e'.repeat(12),
  temporal: 'c'.repeat(12),
  'temporal-relay': 'f'.repeat(12),
  objects: 'd'.repeat(12),
};

interface Shape {
  readonly file: string;
  readonly ports: Readonly<Record<string, string>>;
  readonly volume?: { readonly name: string; readonly target: string };
  readonly network?: string;
  /** Checkout files by the place where they are mounted. */
  readonly binds?: Readonly<Record<string, string>>;
}

const SHAPES: Readonly<Record<ServiceName, Shape>> = {
  postgres: {
    file: 'compose.yaml',
    ports: { '5432/tcp': DATABASE_PORT },
    volume: { name: 'pgdata', target: '/var/lib/postgresql' },
    binds: {
      '/docker-entrypoint-initdb.d/10-offscreen-roles.sh':
        'infra/development/postgres-init.sh',
    },
  },
  redis: {
    file: 'compose.redis.yaml',
    ports: { '6379/tcp': SERVICE_PORTS.redis[0] },
    network: 'cache',
    binds: {
      '/usr/local/etc/redis/redis.conf': 'infra/development/redis.conf',
      '/etc/offscreen/users.acl': '.offscreen-dev-runtime/redis/users.acl',
    },
  },
  rabbitmq: {
    file: 'compose.rabbitmq.yaml',
    ports: {
      '5672/tcp': SERVICE_PORTS.rabbitmq[0],
      '15672/tcp': SERVICE_PORTS.rabbitmq[1],
    },
    volume: { name: 'rabbitmq-data', target: '/var/lib/rabbitmq' },
    network: 'broker',
    binds: {
      '/etc/rabbitmq/conf.d/20-definitions.conf':
        'infra/development/rabbitmq.conf',
      '/etc/rabbitmq/definitions/10-users.json':
        '.offscreen-dev-runtime/rabbitmq/users.json',
      '/etc/rabbitmq/definitions/20-topology.json':
        'infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json',
    },
  },
  temporal: {
    file: 'compose.temporal.yaml',
    ports: {
      '7233/tcp': SERVICE_PORTS.temporal[0],
      '8233/tcp': SERVICE_PORTS.temporal[1],
    },
    volume: { name: 'temporal-data', target: '/home/temporal' },
    network: 'temporal',
  },
  // In the network of the server itself: no network and no port of its own.
  'temporal-relay': {
    file: 'compose.temporal.yaml',
    ports: {},
    binds: {
      '/usr/local/etc/haproxy/haproxy.cfg':
        'infra/development/temporal-relay.cfg',
    },
  },
  objects: {
    file: 'compose.objects.yaml',
    ports: { '8333/tcp': SERVICE_PORTS.objects[0] },
    volume: { name: 'objects-data', target: '/data' },
    network: 'objects',
    binds: {
      '/etc/offscreen/s3.json': '.offscreen-dev-runtime/objects/s3.json',
    },
  },
};

const resource = (
  project: string,
  kind: 'volume' | 'network',
  name: string,
): NamedResource => ({
  name: `${project}_${name}`,
  labels: {
    'com.docker.compose.project': project,
    [`com.docker.compose.${kind}`]: name,
  },
});

function mountsOf(
  { tree, project }: Checkout,
  { volume, binds = {} }: Shape,
): Mount[] {
  const files = Object.entries(binds).map(([target, source]) => ({
    Type: 'bind',
    Source: join(tree, source),
    Destination: target,
    RW: false,
  }));
  return volume === undefined
    ? files
    : [
        {
          Type: 'volume',
          Name: `${project}_${volume.name}`,
          Destination: volume.target,
        },
        ...files,
      ];
}

/** The service as this checkout's own Compose file creates it, running and healthy. */
function ownedService(checkout: Checkout, service: ServiceName): ServiceState {
  const { tree, project } = checkout;
  const shape = SHAPES[service];
  const { volume, network } = shape;
  const mounts = mountsOf(checkout, shape);
  if (service === 'redis') {
    mounts.push({ Type: 'tmpfs', Source: '', Destination: '/data', RW: true });
  }
  return {
    byLabel: ID[service],
    byName: ID[service],
    // The relay starts after the server whose network it shares.
    started:
      service === 'temporal-relay'
        ? '2027-01-01T10:00:05.5Z'
        : '2027-01-01T10:00:00.25Z',
    container: {
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.service': service,
        'com.docker.compose.project.working_dir': tree,
        'com.docker.compose.project.config_files': join(tree, shape.file),
        'com.docker.compose.container-number': '1',
        'com.docker.compose.oneoff': 'False',
      },
      ports: Object.fromEntries(
        Object.entries(shape.ports).map(([inside, port]) => [
          inside,
          [{ HostIp: '127.0.0.1', HostPort: port }],
        ]),
      ),
      mounts,
      networks: network === undefined ? {} : { [`${project}_${network}`]: {} },
      status: 'running',
      health: { Status: 'healthy' },
    },
    ...(volume && { volume: resource(project, 'volume', volume.name) }),
    ...(network !== undefined && {
      network: resource(project, 'network', network),
    }),
  };
}

/** The same status for every member of a group. */
export const allMembers = (group: GroupState, status: string): void => {
  for (const member of Object.keys(group.status)) {
    group.status[member] = status;
  }
};

/** This checkout's own services running and healthy, and both groups running. */
export function ownedState(checkout: Checkout): DockerState {
  const services = {
    postgres: ownedService(checkout, 'postgres'),
    redis: ownedService(checkout, 'redis'),
    rabbitmq: ownedService(checkout, 'rabbitmq'),
    temporal: ownedService(checkout, 'temporal'),
    'temporal-relay': ownedService(checkout, 'temporal-relay'),
    objects: ownedService(checkout, 'objects'),
  };
  const namesOf = (kind: 'volume' | 'network') =>
    [
      'other',
      ...SERVICES.flatMap((name) => services[name][kind]?.name ?? []),
    ].join('\n');
  const groupOf = (...members: string[]): GroupState => ({
    status: Object.fromEntries(members.map((name) => [name, 'running'])),
    directory: checkout.tree,
  });
  return {
    ...services,
    engine: 'unix:///var/run/docker.sock',
    volumes: namesOf('volume'),
    networks: namesOf('network'),
    databaseAddress: `127.0.0.1:${DATABASE_PORT}`,
    observability: groupOf(
      ...['collector', 'prometheus', 'loki', 'tempo', 'grafana'],
    ),
    phoenix: groupOf('phoenix', 'haproxy'),
  };
}

/** Writes one file for each question that the Docker stand-in answers. */
export function writeState(
  folder: string,
  project: string,
  state: DockerState,
): void {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  const answer = (name: string, value: string | object | null) => {
    if (value !== null) {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      writeFileSync(join(folder, name), `${text}\n`);
    }
  };
  answer('engine', state.engine);
  answer('volumes', state.volumes);
  answer('networks', state.networks);
  answer('port', state.databaseAddress);
  answer('stopped', state.stopped === true ? 'yes' : null);
  for (const service of SERVICES) {
    const { byLabel, byName, container, started, volume, network } =
      state[service];
    answer(`started.${service}`, started);
    answer(`label.${service}`, byLabel);
    answer(`name.${service}`, byName);
    answer(`resource.${ID[service]}`, container);
    for (const named of [volume, network]) {
      if (named !== undefined) {
        answer(`resource.${named.name}`, named);
      }
    }
  }
  for (const [name, group] of [
    [project, state.observability],
    [`${project}-phoenix`, state.phoenix],
  ] as const) {
    answer(`group.${name}`, Object.keys(group.status).join('\n'));
    for (const [member, status] of Object.entries(group.status)) {
      const labels = {
        'com.docker.compose.service': member,
        'com.docker.compose.project.working_dir': group.directory,
      };
      answer(`resource.${member}`, { labels, status, health: 'none' });
    }
  }
}

/** The stand-in for `docker`: it notes the call and the names it sees, then prints one of the files. */
export const DOCKER_STAND_IN = `dir="$(dirname "$0")"
# The client alone answers this, whatever the engine does.
[ "$1" != --version ] || exit 0
echo "docker $* [$(env | cut -d= -f1 | sort | paste -sd, -)]" >> "$dir/docker.log"
echo "docker $*" >> "$dir/receipts.log"
emit() { [ -f "$dir/docker-state/$1" ] || exit 1; cat "$dir/docker-state/$1"; }
word() { for w in "\${words[@]}"; do case "$w" in $1*) echo "\${w#$1}"; return ;; esac; done; }
words=("$@")
if [ -f "$dir/docker-state/stopped" ] && [ "$1 $2" != "context inspect" ]; then
  echo "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" >&2
  exit 1
fi
case " $* " in
  # psql without a statement reads one from its input; leaving it unread would break the writer's pipe.
  *" compose "*) case " $* " in *" port "*) emit port ;; *" -c "*) ;; *" -T postgres psql "*) cat >/dev/null ;; esac ;;
  " context inspect "*) printf '%s|false\\n' "$(emit engine)" ; [ -f "$dir/docker-state/engine" ] ;;
  *" volume ls "*) emit volumes ;;
  *" network ls "*) emit networks ;;
  *"{{.State.StartedAt}}"*) name="\${!#}"; name="\${name%-1}"; case "$name" in *-temporal-relay) emit started.temporal-relay ;; *) emit "started.\${name##*-}" ;; esac ;;
  *" inspect "*) for w in "$@"; do [ ! -f "$dir/docker-state/resource.$w" ] || cat "$dir/docker-state/resource.$w"; done ;;
  *" container ls "* | *" ps -q --filter name="*) name="$(word 'name=^/')"; name="\${name%-1$}"; case "$name" in *-temporal-relay) emit name.temporal-relay ;; *) emit "name.\${name##*-}" ;; esac ;;
  *" --all --quiet "*) emit "group.$(word 'label=com.docker.compose.project=')" ;;
  *" ps "*) emit "label.$(word 'label=com.docker.compose.service=')" ;;
esac`;
