// The kinds of rendered Kubernetes objects that the specification tests read, with the fields they
// read. A rendered object that does not have such a field in this shape fails the test that asks.
import { z } from 'zod';

const strings = z
  .record(z.string(), z.string())
  .nullish()
  .transform((value) => value ?? {});
const metadataSchema = z.object({
  name: z.string(),
  namespace: z.string().optional(),
  labels: strings,
  annotations: strings,
});
export const objectSchema = z.looseObject({
  apiVersion: z.string(),
  kind: z.string(),
  metadata: metadataSchema,
  spec: z.unknown().optional(),
});
export type KubernetesObject = z.infer<typeof objectSchema>;

/** One kind of object, and the shape of its `spec`. */
export interface Kind<T> {
  readonly name: string;
  /** Needed where two groups use the same name. */
  readonly group?: string;
  readonly spec: z.ZodType<T>;
}
export interface Typed<T> {
  readonly metadata: z.infer<typeof metadataSchema>;
  readonly spec: T;
}

const probe = z.object({
  httpGet: z.object({ path: z.string() }).optional(),
});
const quantities = z.object({
  cpu: z.union([z.string(), z.number()]).optional(),
  memory: z.union([z.string(), z.number()]).optional(),
});
const resources = z.object({
  requests: quantities.optional(),
  limits: quantities.optional(),
});
const securityContext = z.object({
  runAsNonRoot: z.boolean().optional(),
  runAsUser: z.number().optional(),
  privileged: z.boolean().optional(),
  allowPrivilegeEscalation: z.boolean().optional(),
  seccompProfile: z.object({ type: z.string() }).optional(),
  capabilities: z
    .object({
      add: z.array(z.string()).default([]),
      drop: z.array(z.string()).default([]),
    })
    .optional(),
});
const container = z.object({
  name: z.string(),
  image: z.string(),
  command: z.array(z.string()).optional(),
  args: z.array(z.string()).default([]),
  imagePullPolicy: z.string().optional(),
  env: z
    .array(
      z.object({
        name: z.string(),
        value: z.string().optional(),
        valueFrom: z
          .object({
            secretKeyRef: z
              .object({ name: z.string(), key: z.string() })
              .optional(),
            fieldRef: z.object({ fieldPath: z.string() }).optional(),
          })
          .optional(),
      }),
    )
    .default([]),
  envFrom: z
    .array(z.object({ secretRef: z.object({ name: z.string() }).optional() }))
    .default([]),
  ports: z
    .array(
      z.object({
        name: z.string().optional(),
        containerPort: z.number().optional(),
        hostPort: z.number().optional(),
      }),
    )
    .default([]),
  resources: resources.optional(),
  securityContext: securityContext.optional(),
  startupProbe: probe.optional(),
  livenessProbe: probe.optional(),
  readinessProbe: probe.optional(),
  lifecycle: z
    .object({
      preStop: z.object({ sleep: z.object({ seconds: z.number() }) }),
    })
    .nullish(),
});
export type Container = z.infer<typeof container>;
const podSpec = z.object({
  containers: z.array(container).min(1),
  initContainers: z.array(container).default([]),
  volumes: z.array(z.record(z.string(), z.unknown())).default([]),
  automountServiceAccountToken: z.boolean().optional(),
  terminationGracePeriodSeconds: z.number().optional(),
  restartPolicy: z.string().optional(),
  securityContext: securityContext.optional(),
  hostNetwork: z.boolean().optional(),
  hostPID: z.boolean().optional(),
  hostIPC: z.boolean().optional(),
});
export type PodSpec = z.infer<typeof podSpec>;
const template = z.object({
  metadata: z.object({ labels: strings }).default({ labels: {} }),
  spec: podSpec,
});
export type PodTemplate = z.infer<typeof template>;
const replicated = z.object({ replicas: z.number().default(1), template });

export const DEPLOYMENT = {
  name: 'Deployment',
  spec: replicated.extend({
    strategy: z
      .object({
        type: z.string(),
        rollingUpdate: z
          .object({ maxUnavailable: z.union([z.string(), z.number()]) })
          .optional(),
      })
      .optional(),
  }),
};
/** What the Temporal Worker Controller runs, one Deployment for each build of its template. */
export const WORKER_DEPLOYMENT = {
  name: 'WorkerDeployment',
  group: 'temporal.io',
  spec: z
    .object({
      deployment: DEPLOYMENT.spec,
      rollout: z.object({ strategy: z.string() }),
      sunset: z.object({
        scaledownDelay: z.string(),
        deleteDelay: z.string(),
      }),
      workerOptions: z.object({
        connectionRef: z.object({ name: z.string() }),
        temporalNamespace: z.string(),
        unsafeCustomBuildID: z.string().optional(),
      }),
    })
    // The Pod that it starts is read as that of every other workload.
    .transform((spec) => ({ ...spec, template: spec.deployment.template })),
};
/** The Temporal server that the controller and its Workers reach. */
export const CONNECTION = {
  name: 'Connection',
  group: 'temporal.io',
  spec: z.object({ hostPort: z.string() }),
};
export const STATEFUL_SET = {
  name: 'StatefulSet',
  spec: replicated.extend({
    volumeClaimTemplates: z
      .array(z.object({ spec: z.object({ storageClassName: z.string() }) }))
      .default([]),
  }),
};
export const DAEMON_SET = { name: 'DaemonSet', spec: z.object({ template }) };
export const JOB = {
  name: 'Job',
  spec: z.object({
    backoffLimit: z.number().optional(),
    activeDeadlineSeconds: z.number().optional(),
    template,
  }),
};
export const CRON_JOB = {
  name: 'CronJob',
  spec: z.object({
    schedule: z.string(),
    concurrencyPolicy: z.string().optional(),
    startingDeadlineSeconds: z.number().optional(),
    failedJobsHistoryLimit: z.number().optional(),
    jobTemplate: z.object({ spec: JOB.spec }),
  }),
};
export const POD = { name: 'Pod', spec: podSpec };

export const NAMESPACE = { name: 'Namespace', spec: z.unknown() };
export const SERVICE = {
  name: 'Service',
  spec: z.object({
    type: z.string().optional(),
    externalTrafficPolicy: z.string().optional(),
    selector: strings,
    ports: z
      .array(
        z.object({
          name: z.string().optional(),
          port: z.number(),
          targetPort: z.union([z.number(), z.string()]).optional(),
          protocol: z.string().optional(),
        }),
      )
      .default([]),
  }),
};
export const POD_DISRUPTION_BUDGET = {
  name: 'PodDisruptionBudget',
  spec: z.object({
    maxUnavailable: z.number(),
    selector: z.object({ matchLabels: strings }),
  }),
};
/** Whom a rule admits, whole: a field these tests do not expect must show up in a comparison. */
const peer = z.looseObject({
  namespaceSelector: z.lazy(() => labelSelector).optional(),
  podSelector: z.lazy(() => labelSelector).optional(),
});
const labelSelector = z.looseObject({
  matchLabels: z.record(z.string(), z.string()).optional(),
  matchExpressions: z
    .array(
      z.object({
        key: z.string(),
        operator: z.string(),
        values: z.array(z.string()).default([]),
      }),
    )
    .optional(),
});
export type LabelSelector = z.infer<typeof labelSelector>;
const rulePorts = z
  .array(
    z.object({
      port: z.union([z.number(), z.string()]).optional(),
      protocol: z.string().optional(),
    }),
  )
  .optional();
const rule = z.object({
  from: z.array(peer).optional(),
  to: z.array(peer).optional(),
  ports: rulePorts,
});
/** One ingress or egress rule, with the namespace of its policy where the reader adds it. */
export type NetworkRule = z.infer<typeof rule> & { namespace?: string };
export const NETWORK_POLICY = {
  name: 'NetworkPolicy',
  spec: z.object({
    podSelector: labelSelector,
    policyTypes: z.array(z.string()).default([]),
    ingress: z.array(rule).default([]),
    egress: z.array(rule).default([]),
  }),
};
export const VOLUME_CLAIM = {
  name: 'PersistentVolumeClaim',
  spec: z.object({ storageClassName: z.string().optional() }),
};
export const RESOURCE_DEFINITION = {
  name: 'CustomResourceDefinition',
  spec: z.object({ group: z.string() }),
};

export const GATEWAY = {
  name: 'Gateway',
  spec: z.object({
    listeners: z
      .array(
        z.object({
          name: z.string(),
          protocol: z.string(),
          hostname: z.string().optional(),
          tls: z.object({ mode: z.string() }).optional(),
          allowedRoutes: z
            .object({ namespaces: z.object({ from: z.string() }) })
            .optional(),
        }),
      )
      .min(1),
  }),
};
export const HTTP_ROUTE = {
  name: 'HTTPRoute',
  spec: z.object({
    parentRefs: z.array(
      z.object({ name: z.string(), sectionName: z.string().optional() }),
    ),
    hostnames: z.array(z.string()).default([]),
    rules: z.array(
      z.object({
        matches: z
          .array(z.object({ path: z.object({ value: z.string() }) }))
          .default([]),
        filters: z
          .array(
            z.object({
              type: z.string(),
              requestHeaderModifier: z
                .object({ remove: z.array(z.string()).default([]) })
                .optional(),
              requestRedirect: z.object({ scheme: z.string() }).optional(),
            }),
          )
          .default([]),
        backendRefs: z.array(z.object({ name: z.string() })).default([]),
      }),
    ),
  }),
};
export const CERTIFICATE = {
  name: 'Certificate',
  spec: z.object({
    isCA: z.boolean().default(false),
    issuerRef: z.object({ name: z.string() }),
  }),
};

export const BROKER_CLUSTER = {
  name: 'RabbitmqCluster',
  group: 'rabbitmq.com',
  spec: z.looseObject({ image: z.string() }),
};

const CNPG = 'postgresql.cnpg.io';
export const DATABASE_CLUSTER = {
  name: 'Cluster',
  group: CNPG,
  spec: z.object({
    instances: z.number(),
    imageName: z.string(),
    resources,
    storage: z.object({ storageClass: z.string().optional() }),
    managed: z.object({
      roles: z.array(
        z.object({
          name: z.string(),
          login: z.boolean(),
          superuser: z.boolean().default(false),
          createrole: z.boolean().default(false),
          createdb: z.boolean().default(false),
          passwordSecret: z.object({ name: z.string() }),
        }),
      ),
    }),
    postgresql: z.object({
      pg_hba: z.array(z.string()).default([]),
      parameters: strings,
    }),
    bootstrap: z.object({
      initdb: z.object({ postInitApplicationSQL: z.array(z.string()) }),
    }),
    plugins: z
      .array(z.object({ isWALArchiver: z.boolean().optional() }))
      .default([]),
  }),
};
/** A cluster that is begun from the backups of another (PG-25). */
export const RECOVERING_CLUSTER = {
  name: 'Cluster',
  group: CNPG,
  spec: z.object({
    bootstrap: z.strictObject({
      recovery: z.object({
        source: z.string(),
        database: z.string(),
        owner: z.string(),
        secret: z.object({ name: z.string() }),
        recoveryTarget: z.object({ targetTime: z.string() }).optional(),
      }),
    }),
    externalClusters: z.array(
      z.object({
        name: z.string(),
        plugin: z.object({ name: z.string(), parameters: strings }),
      }),
    ),
    plugins: z.array(
      z.object({
        name: z.string(),
        isWALArchiver: z.boolean().optional(),
        parameters: strings,
      }),
    ),
  }),
};
export const DATABASE = {
  name: 'Database',
  group: CNPG,
  spec: z.object({
    name: z.string(),
    owner: z.string(),
    permissions: z
      .record(
        z.string(),
        z.array(z.object({ name: z.string(), type: z.string() })),
      )
      .default({}),
  }),
};
export const SCHEDULED_BACKUP = {
  name: 'ScheduledBackup',
  group: CNPG,
  spec: z.unknown(),
};
