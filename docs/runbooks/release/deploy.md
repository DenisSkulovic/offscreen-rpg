# Deploy a version

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** a reviewed source revision must be deployed as the running Web and API version.

## Trigger

Use this runbook when a reviewed revision is due to run on the release cluster, either as the first install of the Helm release `offscreen-app` or as an upgrade of it.

Do not use it in these cases:

- The cluster does not exist yet. Use [create the cluster](create-cluster.md) first.
- The running version must be withdrawn. Use [roll back](roll-back.md).

## Authority

Deployment is a live operation on the release environment. It needs the owner's explicit authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations).

## Impact

- Builds two images on the workstation and loads them onto the node of `offscreen-test`.
- Runs the schema migration through [migrate](migrate.md). That step changes the database `lab` and cannot be undone.
- Replaces the Web and API Pods in namespace `lab-edge`. Requests fail while the Pods are replaced, and also during a drain, if [migrate](migrate.md) asks for one.
- Duration: not measured.

## Preconditions

Run every check against context `kind-offscreen-test`. Never switch the default kubectl context.

1. The cluster exists and its node is Ready.

   ```sh
   kubectl --context kind-offscreen-test get nodes
   ```

   Expected: one node, `Ready`.

2. The release is either absent (first install) or it is this one.

   ```sh
   helm --kube-context kind-offscreen-test -n lab-edge list --all
   ```

   Expected: no release (first install), or one release `offscreen-app` in status `deployed` (upgrade).

3. The three application Secrets exist in `lab-edge`. [Create the cluster](create-cluster.md) creates them.

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge get secret game-db-runtime game-db-migrate game-authn
   ```

   Expected: all three listed.

4. The database cluster is healthy.

   ```sh
   kubectl --context kind-offscreen-test -n lab-postgres get cluster lab-pg
   ```

   Expected: `STATUS` is `Cluster in healthy state`.

5. The checkout is clean and at the reviewed revision.

   ```sh
   git status --short
   git rev-parse HEAD
   ```

   Expected: no output from the first command. The second prints the reviewed revision.

6. A private values file exists outside Git. It sets `images.web`, `images.api` and `appOrigin` ([chart values](../../../infra/workloads/chart/values.yaml)). `appOrigin` is the loopback origin of the Gateway port-forward used in the verification below, for example `http://127.0.0.1:8080`.

**Stop conditions.** Stop if any check fails or is ambiguous, and escalate. This includes an unknown Helm release, Job, Pod or database owner in the target, or memory that is too short to build the images.

## Steps

1. **Set the build identity.** `<build-id>` is a new, unique and immutable identifier, such as the reviewed commit SHA. Never reuse an identifier or retag an image, and never use `latest`. `<reviewed-values>` is the path of the private values file from precondition 6.

   ```sh
   export BUILD_ID=<build-id>
   export REVIEWED_VALUES=<reviewed-values>
   ```

   Expected: no output. Running this step again only changes the variables.

2. **Build both images** from the repository root.

   ```sh
   docker build -f infra/images/Dockerfile.api --build-arg BUILD_ID=$BUILD_ID -t offscreen-api:$BUILD_ID .
   docker build -f infra/images/Dockerfile.web --build-arg BUILD_ID=$BUILD_ID -t offscreen-web:$BUILD_ID .
   docker image inspect offscreen-api:$BUILD_ID offscreen-web:$BUILD_ID --format '{{.Id}} {{.Config.User}}'
   ```

   Expected: both builds succeed, and `inspect` prints two image IDs with a non-root user. Record both IDs. Running the build again with the same `BUILD_ID` must produce the same source. If it does not, stop.

3. **Load the images onto the node.**

   ```sh
   kind load docker-image offscreen-web:$BUILD_ID offscreen-api:$BUILD_ID --name offscreen-test
   ```

   Expected: both images are loaded. The chart uses `imagePullPolicy: Never`, so the node runs exactly these images. This step is safe to run again.

4. **Migrate the schema.** Follow [migrate](migrate.md) with the same `BUILD_ID` and `REVIEWED_VALUES`. Continue only when it ends with a confirmed migration or a verified no-op. **Point of no return:** once the migration Job is created, the database cannot be rewound.

5. **Roll out.**

   ```sh
   helm upgrade --install offscreen-app infra/workloads/chart --kube-context kind-offscreen-test --namespace lab-edge \
     -f infra/workloads/profiles/release.yaml -f "$REVIEWED_VALUES" --reset-values \
     --set migration.enabled=false --wait --timeout 5m
   kubectl --context kind-offscreen-test -n lab-edge rollout status deploy/game-web deploy/game-api
   ```

   Expected: Helm reports the release deployed, and both rollouts complete. Running the step again with the same values creates a new Helm revision with no change to the Pods.

## Verification

1. Only the expected objects exist, and they run the recorded images.

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge get deploy,svc,httproute -o wide
   kubectl --context kind-offscreen-test -n lab-edge get pods -o jsonpath='{range .items[*]}{.metadata.name} {.status.containerStatuses[0].imageID}{"\n"}{end}'
   ```

   Expected: Deployments `game-web` and `game-api`, Services `game-web` and `game-api`, and `HTTPRoute/game-edge`. No other object of this release exists. Each Pod reports an image ID that matches the IDs recorded in step 2, and is Ready.

2. The Gateway serves the version. Open a loopback port-forward in a second terminal. The local port must match `appOrigin`.

   ```sh
   kubectl --context kind-offscreen-test -n lab-gateway port-forward --address 127.0.0.1 svc/lab-gateway-traefik 8080:80
   curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/
   ```

   Expected: `200`, with no redirect. Requests under `/api` reach the API without the path being changed.

3. Both services report healthy. Open these port-forwards one at a time.

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge port-forward --address 127.0.0.1 svc/game-web 3000:3000
   curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/healthz/live
   curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/healthz/ready
   kubectl --context kind-offscreen-test -n lab-edge port-forward --address 127.0.0.1 svc/game-api 3001:3001
   curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3001/healthz/live
   curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3001/healthz/ready
   ```

   Expected: `200` for each request. API readiness reflects the database.

Do not start OAuth sign-in traffic as part of this verification.

## Back out

- **Before step 4:** nothing has changed in the cluster except the images loaded onto the node. Stop here. The images can stay on the node.
- **After step 4:** the schema cannot be rewound. If the rollout in step 5 fails, inspect the failure. Then either repair forward with a new build through this runbook, or, if the previous version is compatible with the migrated schema, use [roll back](roll-back.md). Never uninstall the release, delete the cluster or reset the database to back out.

## Escalation

Stop and escalate to the owner in these cases: the migration fails or its outcome is unknown; a Pod runs an image other than the recorded one; health does not return `200`; or an object appears that this release does not own. Record the build identity, both image IDs, the migration attempt, the observed state and the commands run in the issue record that authorized the deployment.

**Exercised:** Not exercised
