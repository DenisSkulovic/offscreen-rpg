# RabbitMQ platform

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The message broker of the [release definition](../../README.md): the RabbitMQ Cluster Operator and the one broker that it runs.

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the service guarantees |
| `operator.values.yaml` | The operator's image, by digest, and what it may use |
| `chart/` | The broker: its `RabbitmqCluster`, what it declares at its start, who reaches it and the release test |
| `chart/definitions/topology.json` | The virtual host `billing`: exchanges, queues, policies and rights. Development and the tests load it too |
| `chart/definitions/smoke.json` | The virtual host of the release test |
| `../../vendor/rabbitmq-cluster-operator-2.23.3.tgz` | The operator, [packaged](#the-operators-package) from its released manifest |
| `tests/rabbitmq.integration.ts` | What the definition renders, and the broker that it describes, run in a container |
| `tests/topology.integration.ts` | The topology on a real broker |
| `tests/management.fixture.ts` | How a test reaches the management interface, shared with the development tests |

## Users

The broker loads its users from `users.json` of the Secret `rabbitmq-definitions-users`, a [definitions file](https://www.rabbitmq.com/docs/definitions) with a `users` list: `api` and `billing-worker`, without a tag, and `smoke` with the tag `management`. The same Secret holds the password of `smoke` under the key `smoke`, for the release test. On Kind, [`secrets.sh`](../../../kind/README.md) makes it and, for the two programs, `rabbitmq-api` and `rabbitmq-billing-worker`. A change of a password takes effect when the broker restarts.

With definitions to load, the broker seeds no user of its own, so the credential that the operator writes into `rabbitmq-default-user` opens nothing. Nobody is given a login to the management interface.

## The operator's package

The operator's makers publish a manifest and no chart. The archive under `vendor/` is that manifest, changed only as follows, and made with these commands in an empty directory:

```sh
curl -fsSLO https://github.com/rabbitmq/cluster-operator/releases/download/v2.23.3/cluster-operator.yml
echo '3ccd8a7c8a7f319ff21c444f3599829242f3cc1c18ae2dedea170cfcefeb8681  cluster-operator.yml' | sha256sum -c
mkdir -p rabbitmq-cluster-operator/templates
printf '%s\n' 'apiVersion: v2' 'name: rabbitmq-cluster-operator' 'description: The RabbitMQ Cluster Operator, packaged from its released manifest' \
  'type: application' 'version: 2.23.3' 'appVersion: 2.23.3' "kubeVersion: '>=1.35.0-0 <1.38.0-0'" > rabbitmq-cluster-operator/Chart.yaml
printf '%s\n' '# Set by the release definition (platform/rabbitmq/operator.values.yaml).' "image: ''" 'resources: {}' "watchedNamespace: ''" > rabbitmq-cluster-operator/values.yaml
# In turn: no Namespace (base makes it); the release's namespace; the image and resources from values;
# the rights bound in the broker's namespace alone, which the operator watches; the definition of
# clusters kept when the release is removed.
sed -e '1,/^---$/d' cluster-operator.yml |
  sed -e 's/rabbitmq-system/{{ .Release.Namespace }}/g' \
    -e 's|image: ghcr.io/rabbitmq/cluster-operator:2.23.3$|image: {{ .Values.image \| quote }}|' \
    -e '/^        resources:$/,/^        securityContext:$/c\        resources: {{ toJson .Values.resources }}\n        securityContext:' \
    -e '/^kind: ClusterRoleBinding$/,/^roleRef:$/{s/^kind: ClusterRoleBinding$/kind: RoleBinding/;s/^  name: rabbitmq-cluster-operator-rolebinding$/&\n  namespace: {{ .Values.watchedNamespace }}/}' \
    -e 's/^        - name: OPERATOR_NAMESPACE$/        - name: OPERATOR_SCOPE_NAMESPACE\n          value: {{ .Values.watchedNamespace }}\n&/' \
    -e '/^kind: CustomResourceDefinition$/,/^  name:/s/^  annotations:$/&\n    helm.sh\/resource-policy: keep/' \
    > rabbitmq-cluster-operator/templates/cluster-operator.yaml
helm package rabbitmq-cluster-operator
```

## Known gaps

- The Collector does not gather the broker's counts yet (OBR-2), so MQ-9 offers them to nobody.
- The superseded installer under [`infra/platform/rabbitmq/`](../../../platform/rabbitmq/README.md) is not removed yet ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).
