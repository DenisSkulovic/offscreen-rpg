
{{- define "offscreen-app.jsonFrom" -}}
{{- $yaml := include .name .ctx -}}
{{- $doc := fromYaml $yaml -}}
{{- if and (kindIs "map" $doc) (hasKey $doc "Error") -}}
{{- fail (printf "fromYaml Error: %s" ($doc.Error | toString)) -}}
{{- end -}}
---
{{ $doc | toJson | println }}
{{- end -}}

{{- define "offscreen-app.validate" -}}
{{- $mode := required "profile must set mode" .Values.mode -}}
{{- $section := default "all" .Values.section -}}
{{- $allowed := list "all" "deployments" "namespaces" "services" "migration" "edge" "authority" "workers" "worker" -}}
{{- if not (has $section $allowed) -}}{{- fail (printf "unsupported section %s" $section) -}}{{- end -}}
{{- if eq $mode "development" -}}
{{- if has $section (list "migration" "edge" "authority" "workers" "worker") -}}{{- fail "release section is not valid for development" -}}{{- end -}}
{{- $b := required "development bindings are required" .Values.bindings -}}
{{- $slot := required "bindings.slotId" $b.slotId -}}
{{- if not (regexMatch "^dev-[1-9][0-9]*$" $slot) -}}{{- fail "invalid slotId" -}}{{- end -}}
{{- $digits := trimPrefix "dev-" $slot -}}
{{- $expected := printf "offscreen-dev-%s" $digits -}}
{{- if ne (toString $b.namespace) (toString $expected) -}}{{- fail "bindings.namespace must derive from slotId" -}}{{- end -}}
{{- if ne $b.cookiePrefix $slot -}}{{- fail "bindings.cookiePrefix must equal slotId" -}}{{- end -}}
{{- if ne $b.temporalNamespace $b.namespace -}}{{- fail "bindings.temporalNamespace must equal namespace" -}}{{- end -}}
{{- if not $b.schemaReady -}}{{- fail "schemaReady must be true" -}}{{- end -}}
{{- if not $b.dbSecret -}}{{- fail "missing bindings.dbSecret" -}}{{- end -}}
{{- if not $b.appSecret -}}{{- fail "missing bindings.appSecret" -}}{{- end -}}
{{- if not $b.objectStorage -}}{{- fail "missing bindings.objectStorage" -}}{{- end -}}
{{- if hasKey $b "agentWorker" -}}
{{- $a := $b.agentWorker -}}
{{- if not (kindIs "map" $a) -}}{{- fail "bindings.agentWorker must be an object" -}}{{- end -}}
{{- range $k, $_ := $a -}}
{{- if not (has $k (list "ref" "bundleSha256" "namespaceId" "replicas" "memoryProfile")) -}}{{- fail (printf "bindings.agentWorker unknown field %s" $k) -}}{{- end -}}
{{- end -}}
{{- if not (regexMatch "^offscreen-dev-workspace:agent-[0-9a-f]{64}$" (toString $a.ref)) -}}{{- fail "bindings.agentWorker.ref must be an exact agent artifact ref" -}}{{- end -}}
{{- if not (regexMatch "^[0-9a-f]{64}$" (toString $a.bundleSha256)) -}}{{- fail "bindings.agentWorker.bundleSha256 invalid" -}}{{- end -}}
{{- if not (regexMatch "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" (toString $a.namespaceId)) -}}{{- fail "bindings.agentWorker.namespaceId invalid" -}}{{- end -}}
{{- if not (and (not (kindIs "string" $a.replicas)) (has (toString $a.replicas) (list "0" "1" "2"))) -}}{{- fail "bindings.agentWorker.replicas must be 0, 1 or 2" -}}{{- end -}}
{{- if not (has (toString $a.memoryProfile) (list "lean" "fallback")) -}}{{- fail "bindings.agentWorker.memoryProfile invalid" -}}{{- end -}}
{{- end -}}
{{- if hasKey $b "apiFoundation" -}}
{{- $f := $b.apiFoundation -}}
{{- if not (kindIs "map" $f) -}}{{- fail "bindings.apiFoundation must be an object" -}}{{- end -}}
{{- if not (hasKey $b "agentWorker") -}}{{- fail "bindings.apiFoundation requires bindings.agentWorker" -}}{{- end -}}
{{- range $k, $_ := $f -}}
{{- if not (has $k (list "ref" "namespaceId" "replicas")) -}}{{- fail (printf "bindings.apiFoundation unknown field %s" $k) -}}{{- end -}}
{{- end -}}
{{- if not (regexMatch "^offscreen-dev-workspace:api-foundation-[0-9a-f]{64}$" (toString $f.ref)) -}}{{- fail "bindings.apiFoundation.ref must be an exact api-foundation artifact ref" -}}{{- end -}}
{{- if not (regexMatch "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" (toString $f.namespaceId)) -}}{{- fail "bindings.apiFoundation.namespaceId invalid" -}}{{- end -}}
{{- if ne (toString $f.namespaceId) (toString $b.agentWorker.namespaceId) -}}{{- fail "bindings.apiFoundation.namespaceId must equal bindings.agentWorker.namespaceId" -}}{{- end -}}
{{- if not (and (not (kindIs "string" $f.replicas)) (has (toString $f.replicas) (list "0" "1" "3"))) -}}{{- fail "bindings.apiFoundation.replicas must be 0, 1 or 3" -}}{{- end -}}
{{- end -}}
{{- if ne (int .Values.replicas) 1 -}}{{- fail "development requires replicas=1" -}}{{- end -}}
{{- if .Values.replicasByRole -}}
{{- range $role, $count := .Values.replicasByRole -}}
{{- if ne (int $count) 1 -}}{{- fail (printf "development requires one replica per role; %s=%v" $role $count) -}}{{- end -}}
{{- end -}}
{{- end -}}
{{- else if eq $mode "release" -}}
{{- if .Values.bindings -}}
{{- if gt (len .Values.bindings) 0 -}}{{- fail "release profile does not accept bindings" -}}{{- end -}}
{{- end -}}
{{- if eq $section "worker" -}}
{{- $wd := required "workerDeployment is required when section is worker" .Values.workerDeployment -}}
{{- include "offscreen-app.validate.workerDeployment" $wd -}}
{{- else if hasKey .Values "workerDeployment" -}}
{{- fail "workerDeployment is only valid when section is worker" -}}
{{- end -}}
{{- else -}}{{- fail "invalid mode" -}}{{- end -}}
{{- if eq $mode "development" -}}
{{- if hasKey .Values "workerDeployment" -}}{{- fail "workerDeployment is only valid when section is worker" -}}{{- end -}}
{{- end -}}
{{- end -}}

{{- define "offscreen-app.env.s3" -}}
{{- $os := . -}}
{{- $bucket := required "objectStorage.bucket" $os.bucket -}}
{{- $region := required "objectStorage.region" $os.region -}}
{{- if kindIs "invalid" $os.forcePathStyle -}}{{- fail "objectStorage.forcePathStyle must be a boolean" -}}{{- end -}}
{{- $cred := required "objectStorage.credentials" $os.credentials -}}
{{- $mode := required "objectStorage.credentials.mode" $cred.mode -}}
{{- if and (ne $mode "secret") (ne $mode "default-chain") -}}{{- fail "invalid objectStorage.credentials.mode" -}}{{- end -}}
{{- if and (eq $mode "secret") (not $cred.secretName) -}}{{- fail "objectStorage.credentials.secretName is required" -}}{{- end -}}
{{- if and (eq $mode "default-chain") $cred.secretName -}}{{- fail "objectStorage.credentials.secretName is not valid for default-chain" -}}{{- end -}}
- name: OFFSCREEN_DOCUMENT_STORE
  value: "s3"
- name: OFFSCREEN_DOCUMENT_S3_BUCKET
  value: {{ $bucket | quote }}
- name: OFFSCREEN_DOCUMENT_S3_REGION
  value: {{ $region | quote }}
{{- if $os.endpoint }}
- name: OFFSCREEN_DOCUMENT_S3_ENDPOINT
  value: {{ $os.endpoint | quote }}
{{- end }}
{{- if $os.prefix }}
- name: OFFSCREEN_DOCUMENT_S3_PREFIX
  value: {{ $os.prefix | quote }}
{{- end }}
- name: OFFSCREEN_DOCUMENT_S3_FORCE_PATH_STYLE
  value: {{ ternary "true" "false" $os.forcePathStyle | quote }}
{{- if eq $mode "secret" }}
- name: OFFSCREEN_DOCUMENT_S3_ACCESS_KEY_ID
  valueFrom:
    secretKeyRef:
      name: {{ $cred.secretName | quote }}
      key: access-key-id
- name: OFFSCREEN_DOCUMENT_S3_SECRET_ACCESS_KEY
  valueFrom:
    secretKeyRef:
      name: {{ $cred.secretName | quote }}
      key: secret-access-key
{{- end }}
{{- end -}}

{{- define "offscreen-app.roleReplicas" -}}
{{- $ctx := .ctx -}}
{{- $role := .role -}}
{{- if and $ctx.Values.replicasByRole (hasKey $ctx.Values.replicasByRole $role) -}}
{{- index $ctx.Values.replicasByRole $role -}}
{{- else -}}
{{- $ctx.Values.replicas -}}
{{- end -}}
{{- end -}}

{{- define "offscreen-app.dev.labels" -}}
app: {{ .app | quote }}
offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
offscreen.dev/owner: offscreen-dev
offscreen.rpg/profile: dev-slot
{{- end -}}

{{- define "offscreen-app.release.labels.metadata" -}}
app: {{ .app | quote }}
offscreen.rpg/lab: disposable
{{- end -}}

{{- define "offscreen-app.release.labels.pod" -}}
app: {{ .app | quote }}
offscreen.rpg/lab: disposable
offscreen.rpg/chaos-eligible: "true"
{{- end -}}

{{- define "offscreen-app.dev.security.pod" -}}
runAsNonRoot: true
runAsUser: {{ .Values.podSecurity.runAsUser }}
runAsGroup: {{ .Values.podSecurity.runAsGroup }}
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{- define "offscreen-app.dev.security.container" -}}
allowPrivilegeEscalation: {{ .Values.podSecurity.allowPrivilegeEscalation }}
capabilities:
  drop:
    - ALL
{{- end -}}

{{- define "offscreen-app.release.security.pod" -}}
runAsNonRoot: {{ .Values.podSecurity.runAsNonRoot }}
runAsUser: {{ .Values.podSecurity.runAsUser }}
runAsGroup: {{ .Values.podSecurity.runAsGroup }}
seccompProfile:
  type: {{ .Values.podSecurity.seccompProfile.type | quote }}
{{- end -}}

{{- define "offscreen-app.release.security.pod.web" -}}
runAsNonRoot: {{ .Values.podSecurity.runAsNonRoot }}
runAsUser: {{ .Values.release.webRunAsUser }}
runAsGroup: {{ .Values.release.webRunAsGroup }}
seccompProfile:
  type: {{ .Values.podSecurity.seccompProfile.type | quote }}
{{- end -}}

{{- define "offscreen-app.release.security.container" -}}
allowPrivilegeEscalation: {{ .Values.podSecurity.allowPrivilegeEscalation }}
capabilities:
  drop:
    - ALL
{{- end -}}

{{- define "offscreen-app.podSpecFlags" -}}
automountServiceAccountToken: {{ .Values.automountServiceAccountToken }}
enableServiceLinks: {{ .Values.enableServiceLinks }}
{{- end -}}

{{- define "offscreen-app.doc.namespace.dev" -}}
apiVersion: v1
kind: Namespace
metadata:
  name: {{ .Values.bindings.namespace }}
  labels:
    {{- include "offscreen-app.dev.labels" (dict "app" "slot" "Values" .Values) | nindent 4 }}
{{- end -}}


{{- define "offscreen-app.doc.namespace.release.edge" -}}
apiVersion: v1
kind: Namespace
metadata:
  name: {{ .Values.namespaces.edge | quote }}
  labels:
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
{{- end -}}


{{- define "offscreen-app.doc.namespace.release.authority" -}}
apiVersion: v1
kind: Namespace
metadata:
  name: {{ .Values.namespaces.authority | quote }}
  labels:
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
{{- end -}}


{{- define "offscreen-app.doc.namespace.release.workers" -}}
apiVersion: v1
kind: Namespace
metadata:
  name: {{ .Values.namespaces.workers | quote }}
  labels:
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
{{- end -}}

{{- define "offscreen-app.doc.service.game-web.dev" -}}
apiVersion: v1
kind: Service
metadata:
  name: {{ .Values.catalog.deployments.web | quote }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.web | quote }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  type: ClusterIP
  selector:
    app: {{ .Values.catalog.deployments.web | quote }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  ports:
    - name: http
      port: {{ .Values.catalog.httpPorts.web }}
      targetPort: http
{{- end -}}

{{- define "offscreen-app.doc.service.game-api.dev" -}}
apiVersion: v1
kind: Service
metadata:
  name: {{ .Values.catalog.deployments.api | quote }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.api | quote }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  type: ClusterIP
  selector:
    app: {{ .Values.catalog.deployments.api | quote }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  ports:
    - name: http
      port: {{ .Values.catalog.httpPorts.api }}
      targetPort: http
{{- end -}}

{{- define "offscreen-app.doc.service.game-authority.dev" -}}
apiVersion: v1
kind: Service
metadata:
  name: {{ .Values.catalog.deployments.authority | quote }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.authority | quote }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  type: ClusterIP
  selector:
    app: {{ .Values.catalog.deployments.authority | quote }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  ports:
    - name: http
      port: {{ .Values.catalog.httpPorts.authority }}
      targetPort: http
{{- end -}}

{{- define "offscreen-app.doc.service.game-web.release" -}}
apiVersion: "v1"
kind: "Service"
metadata:
  name: {{ .Values.catalog.deployments.web | quote }}
  namespace: {{ .Values.namespaces.edge | quote }}
  labels:
    app: {{ .Values.catalog.deployments.web | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  type: "ClusterIP"
  selector:
    app: {{ .Values.catalog.deployments.web | quote }}
  ports:
    -
      name: "http"
      port: {{ .Values.catalog.httpPorts.web }}
      targetPort: "http"
{{- end -}}

{{- define "offscreen-app.doc.service.game-api.release" -}}
apiVersion: "v1"
kind: "Service"
metadata:
  name: {{ .Values.catalog.deployments.api | quote }}
  namespace: {{ .Values.namespaces.edge | quote }}
  labels:
    app: {{ .Values.catalog.deployments.api | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  type: "ClusterIP"
  selector:
    app: {{ .Values.catalog.deployments.api | quote }}
  ports:
    -
      name: "http"
      port: {{ .Values.catalog.httpPorts.api }}
      targetPort: "http"
{{- end -}}

{{- define "offscreen-app.doc.service.game-authority.release" -}}
apiVersion: "v1"
kind: "Service"
metadata:
  name: {{ .Values.catalog.deployments.authority | quote }}
  namespace: {{ .Values.namespaces.authority | quote }}
  labels:
    app: {{ .Values.catalog.deployments.authority | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  type: "ClusterIP"
  selector:
    app: {{ .Values.catalog.deployments.authority | quote }}
  ports:
    -
      name: "http"
      port: {{ .Values.catalog.httpPorts.authority }}
      targetPort: "http"
{{- end -}}

{{- define "offscreen-app.doc.job.migrate.release" -}}
apiVersion: "batch/v1"
kind: "Job"
metadata:
  name: "game-migrate"
  namespace: {{ .Values.namespaces.edge | quote }}
  labels:
    app: "game-migrate"
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  backoffLimit: 0
  template:
    metadata:
      labels:
        app: "game-migrate"
        offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
    spec:
      restartPolicy: "Never"
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.release.security.pod" . | nindent 8 }}
      containers:
        -
          name: "migrate"
          image: {{ .Values.images.migrate | quote }}
          imagePullPolicy: {{ .Values.imagePullPolicy | quote }}
          command:
{{- toYaml .Values.release.migrateCommand | nindent 12 }}
          env:
            -
              name: "DATABASE_URL"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.dbSecret | quote }}
                  key: "uri"
          securityContext:
            {{- include "offscreen-app.release.security.container" . | nindent 12 }}
          resources:
            requests:
              cpu: {{ .Values.release.migrateResources.requests.cpu | quote }}
              memory: {{ .Values.release.migrateResources.requests.memory | quote }}
            limits:
              memory: {{ .Values.release.migrateResources.limits.memory | quote }}
{{- end -}}













{{- define "offscreen-app.doc.deployment.game-web.release" -}}
apiVersion: "apps/v1"
kind: "Deployment"
metadata:
  name: {{ .Values.catalog.deployments.web | quote }}
  namespace: {{ .Values.namespaces.edge | quote }}
  labels:
    app: {{ .Values.catalog.deployments.web | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "web") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.web | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.web | quote }}
        offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
        offscreen.rpg/chaos-eligible: "true"
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.release.security.pod.web" . | nindent 8 }}
      containers:
        -
          name: {{ .Values.catalog.containers.web | quote }}
          image: {{ .Values.images.web | quote }}
          imagePullPolicy: {{ .Values.imagePullPolicy | quote }}
          ports:
            -
              name: "http"
              containerPort: {{ .Values.catalog.httpPorts.web }}
          env:
            -
              name: "HOSTNAME"
              value: "0.0.0.0"
            -
              name: "OFFSCREEN_WEB_PROFILE"
              value: "release-edge"
            -
              name: "OFFSCREEN_WEB_API_NAMESPACE"
              value: {{ include "offscreen-app.web.release.apiNamespace" . | quote }}
          readinessProbe:
            httpGet:
              path: "/healthz/ready"
              port: "http"
            periodSeconds: {{ .Values.readiness.periodSeconds }}
            timeoutSeconds: {{ .Values.readiness.timeoutSeconds }}
            failureThreshold: {{ .Values.readiness.web.failureThreshold }}
          securityContext:
            {{- include "offscreen-app.release.security.container" . | nindent 12 }}
          resources:
            requests:
              cpu: {{ .Values.resources.requests.cpu | quote }}
              memory: {{ .Values.resources.requests.web.memory | quote }}
            limits:
              memory: {{ .Values.resources.limits.web.memory | quote }}
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-api.release" -}}
apiVersion: "apps/v1"
kind: "Deployment"
metadata:
  name: {{ .Values.catalog.deployments.api | quote }}
  namespace: {{ .Values.namespaces.edge | quote }}
  labels:
    app: {{ .Values.catalog.deployments.api | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "api") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.api | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.api | quote }}
        offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
        offscreen.rpg/chaos-eligible: "true"
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.release.security.pod" . | nindent 8 }}
      containers:
        -
          name: {{ .Values.catalog.containers.api | quote }}
          image: {{ .Values.images.api | quote }}
          imagePullPolicy: {{ .Values.imagePullPolicy | quote }}
          ports:
            -
              name: "http"
              containerPort: {{ .Values.catalog.httpPorts.api }}
          env:
            -
              name: "API_HOST"
              value: "0.0.0.0"
            -
              name: "API_PORT"
              value: {{ .Values.catalog.httpPorts.api | quote }}
            -
              name: "APP_ORIGIN"
              value: {{ .Values.release.appOrigin | quote }}
            -
              name: "GAME_AUTHORITY_MODE"
              value: "distributed"
            -
              name: "GAME_AUTHORITY_ORIGIN"
              value: {{ .Values.release.authorityOrigin | quote }}
            {{- include "offscreen-app.env.s3" .Values.release.objectStorage | nindent 12 }}
            -
              name: "OFFSCREEN_DEFAULT_RULE_ROOT_HASH"
              value: {{ .Values.release.ruleRootHash | quote }}
            -
              name: "DATABASE_URL"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.dbSecret | quote }}
                  key: "uri"
            -
              name: "GAME_AUTHORITY_SERVICE_TOKEN"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "game-authority-service-token"
            -
              name: "BETTER_AUTH_SECRET"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "better-auth-secret"
            -
              name: "GITHUB_CLIENT_ID"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "github-client-id"
            -
              name: "GITHUB_CLIENT_SECRET"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "github-client-secret"
          readinessProbe:
            tcpSocket:
              port: "http"
            periodSeconds: {{ .Values.readiness.periodSeconds }}
            timeoutSeconds: {{ .Values.readiness.timeoutSeconds }}
            failureThreshold: {{ .Values.readiness.api.failureThreshold }}
          securityContext:
            {{- include "offscreen-app.release.security.container" . | nindent 12 }}
          resources:
            requests:
              cpu: {{ .Values.resources.requests.cpu | quote }}
              memory: {{ .Values.resources.requests.api.memory | quote }}
            limits:
              memory: {{ .Values.resources.limits.api.memory | quote }}
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-authority.release" -}}
apiVersion: "apps/v1"
kind: "Deployment"
metadata:
  name: {{ .Values.catalog.deployments.authority | quote }}
  namespace: {{ .Values.namespaces.authority | quote }}
  labels:
    app: {{ .Values.catalog.deployments.authority | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "authority") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.authority | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.authority | quote }}
        offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
        offscreen.rpg/chaos-eligible: "true"
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.release.security.pod" . | nindent 8 }}
      containers:
        -
          name: {{ .Values.catalog.containers.authority | quote }}
          image: {{ .Values.images.authority | quote }}
          imagePullPolicy: {{ .Values.imagePullPolicy | quote }}
          ports:
            -
              name: "http"
              containerPort: {{ .Values.catalog.httpPorts.authority }}
          env:
            -
              name: "GAME_AUTHORITY_HOST"
              value: "0.0.0.0"
            -
              name: "GAME_AUTHORITY_PORT"
              value: {{ .Values.catalog.httpPorts.authority | quote }}
            -
              name: "DATABASE_URL"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.dbSecret | quote }}
                  key: "uri"
            -
              name: "OFFSCREEN_WRITER_EXECUTION_MODE"
              value: {{ .Values.release.writerExecutionMode | quote }}
            {{- include "offscreen-app.env.s3" .Values.release.objectStorage | nindent 12 }}
            -
              name: "OFFSCREEN_DEFAULT_RULE_ROOT_HASH"
              value: {{ .Values.release.ruleRootHash | quote }}
            -
              name: "GAME_AUTHORITY_SERVICE_TOKEN"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "game-authority-service-token"
            -
              name: "GAME_AUTHORITY_CONTROL_TOKEN"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "game-authority-control-token"
            -
              name: "GAME_AUTHORITY_EXECUTOR_TOKEN"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "game-authority-executor-token"
          readinessProbe:
            tcpSocket:
              port: "http"
            periodSeconds: {{ .Values.readiness.periodSeconds }}
            timeoutSeconds: {{ .Values.readiness.timeoutSeconds }}
            failureThreshold: {{ .Values.readiness.authority.failureThreshold }}
          securityContext:
            {{- include "offscreen-app.release.security.container" . | nindent 12 }}
          resources:
            requests:
              cpu: {{ .Values.resources.requests.cpu | quote }}
              memory: {{ .Values.resources.requests.authority.memory | quote }}
            limits:
              memory: {{ .Values.resources.limits.authority.memory | quote }}
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-control.release" -}}
apiVersion: "apps/v1"
kind: "Deployment"
metadata:
  name: {{ .Values.catalog.deployments.control | quote }}
  namespace: {{ .Values.namespaces.workers | quote }}
  labels:
    app: {{ .Values.catalog.deployments.control | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "control") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.control | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.control | quote }}
        offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
        offscreen.rpg/chaos-eligible: "true"
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.release.security.pod" . | nindent 8 }}
      containers:
        -
          name: {{ .Values.catalog.containers.control | quote }}
          image: {{ .Values.images.worker | quote }}
          imagePullPolicy: {{ .Values.imagePullPolicy | quote }}
          command:
{{- toYaml .Values.workerCommands.control | nindent 12 }}
          env:
            -
              name: "TEMPORAL_ADDRESS"
              value: {{ .Values.release.temporalAddress | quote }}
            -
              name: "TEMPORAL_NAMESPACE"
              value: {{ .Values.release.temporalNamespace | quote }}
            -
              name: "TEMPORAL_TASK_QUEUE"
              value: "control"
            -
              name: "GAME_AUTHORITY_ORIGIN"
              value: {{ .Values.release.authorityOrigin | quote }}
            -
              name: "GAME_AUTHORITY_CONTROL_TOKEN"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "game-authority-control-token"
          securityContext:
            {{- include "offscreen-app.release.security.container" . | nindent 12 }}
          resources:
            requests:
              cpu: {{ .Values.resources.requests.cpu | quote }}
              memory: {{ .Values.resources.requests.control.memory | quote }}
            limits:
              memory: {{ .Values.resources.limits.control.memory | quote }}
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-executor.release" -}}
apiVersion: "apps/v1"
kind: "Deployment"
metadata:
  name: {{ .Values.catalog.deployments.executor | quote }}
  namespace: {{ .Values.namespaces.workers | quote }}
  labels:
    app: {{ .Values.catalog.deployments.executor | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "executor") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.executor | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.executor | quote }}
        offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
        offscreen.rpg/chaos-eligible: "true"
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.release.security.pod" . | nindent 8 }}
      containers:
        -
          name: {{ .Values.catalog.containers.executor | quote }}
          image: {{ .Values.images.worker | quote }}
          imagePullPolicy: {{ .Values.imagePullPolicy | quote }}
          command:
{{- toYaml .Values.workerCommands.executor | nindent 12 }}
          env:
            -
              name: "TEMPORAL_ADDRESS"
              value: {{ .Values.release.temporalAddress | quote }}
            -
              name: "TEMPORAL_NAMESPACE"
              value: {{ .Values.release.temporalNamespace | quote }}
            -
              name: "TEMPORAL_TASK_QUEUE"
              value: "storyteller-execute-v1"
            -
              name: "GAME_AUTHORITY_ORIGIN"
              value: {{ .Values.release.authorityOrigin | quote }}
            -
              name: "GAME_AUTHORITY_EXECUTOR_TOKEN"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.runtimeSecret | quote }}
                  key: "game-authority-executor-token"
            -
              name: "OFFSCREEN_WRITER_EXECUTION_MODE"
              value: {{ .Values.release.writerExecutionMode | quote }}
          securityContext:
            {{- include "offscreen-app.release.security.container" . | nindent 12 }}
          resources:
            requests:
              cpu: {{ .Values.resources.requests.cpu | quote }}
              memory: {{ .Values.resources.requests.executor.memory | quote }}
            limits:
              memory: {{ .Values.resources.limits.executor.memory | quote }}
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-relay.release" -}}
apiVersion: "apps/v1"
kind: "Deployment"
metadata:
  name: {{ .Values.catalog.deployments.relay | quote }}
  namespace: {{ .Values.namespaces.workers | quote }}
  labels:
    app: {{ .Values.catalog.deployments.relay | quote }}
    offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "relay") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.relay | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.relay | quote }}
        offscreen.rpg/lab: {{ .Values.release.labLabel | quote }}
        offscreen.rpg/chaos-eligible: "true"
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.release.security.pod" . | nindent 8 }}
      containers:
        -
          name: {{ .Values.catalog.containers.relay | quote }}
          image: {{ .Values.images.worker | quote }}
          imagePullPolicy: {{ .Values.imagePullPolicy | quote }}
          command:
{{- toYaml .Values.workerCommands.relay | nindent 12 }}
          env:
            -
              name: "DATABASE_URL"
              valueFrom:
                secretKeyRef:
                  name: {{ .Values.release.dbSecret | quote }}
                  key: "uri"
            -
              name: "TEMPORAL_ADDRESS"
              value: {{ .Values.release.temporalAddress | quote }}
            -
              name: "TEMPORAL_NAMESPACE"
              value: {{ .Values.release.temporalNamespace | quote }}
            -
              name: "STORYTELLER_DISTRIBUTED_V1"
              value: {{ .Values.release.relayDistributed | quote }}
            {{- include "offscreen-app.env.s3" .Values.release.objectStorage | nindent 12 }}
          securityContext:
            {{- include "offscreen-app.release.security.container" . | nindent 12 }}
          resources:
            requests:
              cpu: {{ .Values.resources.requests.cpu | quote }}
              memory: {{ .Values.resources.requests.relay.memory | quote }}
            limits:
              memory: {{ .Values.resources.limits.relay.memory | quote }}
{{- end -}}

{{/* Web API namespace binding (explicit key; no origin string reaches the web container). */}}
{{- define "offscreen-app.web.release.apiNamespace" -}}
{{- $ns := .Values.release.webApiNamespace | default "" -}}
{{- if not (regexMatch "^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$" $ns) -}}
{{- fail "release.webApiNamespace must be one DNS label" -}}
{{- end -}}
{{- if hasPrefix "offscreen-dev-" $ns -}}
{{- fail "release.webApiNamespace must not be a dev slot namespace" -}}
{{- end -}}
{{- $ns -}}
{{- end -}}

{{- define "offscreen-app.web.dev.apiNamespace" -}}
{{- if not (regexMatch "^dev-[1-9][0-9]*$" (.Values.bindings.slotId | default "")) -}}
{{- fail "bindings.slotId must be dev-N" -}}
{{- end -}}
{{- $derived := printf "offscreen-dev-%s" (trimPrefix "dev-" .Values.bindings.slotId) -}}
{{- if ne (.Values.bindings.namespace | default "") $derived -}}
{{- fail (printf "bindings.namespace must be %s for slot %s" $derived .Values.bindings.slotId) -}}
{{- end -}}
{{- $derived -}}
{{- end -}}

{{- define "offscreen-app.dev.env.web" -}}
- name: OFFSCREEN_DEV_SLOT
  value: {{ .Values.bindings.slotId | quote }}
- name: OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR
  value: {{ .Values.bindings.receiptDir | quote }}
- name: OFFSCREEN_WEB_PROFILE
  value: "dev-slot"
- name: OFFSCREEN_WEB_API_NAMESPACE
  value: {{ include "offscreen-app.web.dev.apiNamespace" . | quote }}
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-web.dev" -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Values.catalog.deployments.web }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.web }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "web") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.web }}
      offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.web }}
        offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
        offscreen.dev/owner: offscreen-dev
        offscreen.rpg/profile: dev-slot
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.dev.security.pod" . | nindent 8 }}
      containers:
      - name: {{ .Values.catalog.containers.web }}
        image: {{ .Values.bindings.images.web | quote }}
        imagePullPolicy: {{ .Values.imagePullPolicy }}
        workingDir: {{ .Values.workingDirs.web | quote }}
        {{/* Host web READY: pod image + HTTP /sign-in — not compiled-generation proof. */}}
        command:
{{- toYaml .Values.commands.web | nindent 10 }}
        ports:
          - name: http
            containerPort: {{ .Values.catalog.httpPorts.web }}
        env:
          {{- include "offscreen-app.dev.env.web" . | nindent 10 }}
        readinessProbe:
          httpGet:
            path: /healthz/ready
            port: http
          periodSeconds: {{ .Values.readiness.periodSeconds }}
          timeoutSeconds: {{ .Values.readiness.timeoutSeconds }}
          failureThreshold: {{ .Values.readiness.web.failureThreshold }}
        securityContext:
          {{- include "offscreen-app.dev.security.container" . | nindent 10 }}
        resources:
          requests:
            cpu: {{ .Values.resources.requests.cpu | quote }}
            memory: {{ .Values.resources.requests.web.memory | quote }}
{{- end -}}

{{- define "offscreen-app.dev.env.api" -}}
- name: OFFSCREEN_DEV_SLOT
  value: {{ .Values.bindings.slotId | quote }}
- name: OFFSCREEN_DEV_WATCHED_COMPILATION
  value: "1"
- name: OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR
  value: {{ .Values.bindings.receiptDir | quote }}
- name: DB_POOL_MAX
  value: {{ .Values.bindings.dbPoolMax | quote }}
- name: APP_ORIGIN
  value: {{ printf "http://127.0.0.1:%v" .Values.bindings.gamePort | quote }}
- name: BETTER_AUTH_COOKIE_PREFIX
  value: {{ .Values.bindings.cookiePrefix | quote }}
- name: GAME_AUTHORITY_ORIGIN
  value: {{ .Values.bindings.authorityOrigin | quote }}
- name: GAME_AUTHORITY_MODE
  value: {{ .Values.dev.authorityMode | quote }}
- name: API_HOST
  value: "0.0.0.0"
- name: API_PORT
  value: {{ .Values.catalog.httpPorts.api | quote }}
{{- include "offscreen-app.env.s3" .Values.bindings.objectStorage | nindent 0 }}
- name: DATABASE_URL
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.dbSecret }}
      key: uri
- name: GAME_AUTHORITY_SERVICE_TOKEN
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: game-authority-service-token
- name: BETTER_AUTH_SECRET
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: better-auth-secret
- name: GITHUB_CLIENT_ID
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: github-client-id
- name: GITHUB_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: github-client-secret
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-api.dev" -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Values.catalog.deployments.api }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.api }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "api") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.api }}
      offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.api }}
        offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
        offscreen.dev/owner: offscreen-dev
        offscreen.rpg/profile: dev-slot
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.dev.security.pod" . | nindent 8 }}
      containers:
      - name: {{ .Values.catalog.containers.api }}
        image: {{ .Values.bindings.images.api | quote }}
        imagePullPolicy: {{ .Values.imagePullPolicy }}
        workingDir: {{ .Values.workingDirs.api | quote }}
        command:
{{- toYaml .Values.commands.api | nindent 10 }}
        ports:
          - name: http
            containerPort: {{ .Values.catalog.httpPorts.api }}
        env:
          {{- include "offscreen-app.dev.env.api" . | nindent 10 }}
        readinessProbe:
          tcpSocket:
            port: http
          periodSeconds: {{ .Values.readiness.periodSeconds }}
          timeoutSeconds: {{ .Values.readiness.timeoutSeconds }}
          failureThreshold: {{ .Values.readiness.api.failureThreshold }}
        securityContext:
          {{- include "offscreen-app.dev.security.container" . | nindent 10 }}
        resources:
          requests:
            cpu: {{ .Values.resources.requests.cpu | quote }}
            memory: {{ .Values.resources.requests.api.memory | quote }}
{{- end -}}

{{- define "offscreen-app.dev.env.authority" -}}
- name: OFFSCREEN_DEV_SLOT
  value: {{ .Values.bindings.slotId | quote }}
- name: OFFSCREEN_DEV_WATCHED_COMPILATION
  value: "1"
- name: OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR
  value: {{ .Values.bindings.receiptDir | quote }}
- name: DB_POOL_MAX
  value: {{ .Values.bindings.dbPoolMax | quote }}
{{- include "offscreen-app.env.s3" .Values.bindings.objectStorage | nindent 0 }}
- name: GAME_AUTHORITY_HOST
  value: "0.0.0.0"
- name: GAME_AUTHORITY_PORT
  value: {{ .Values.catalog.httpPorts.authority | quote }}
- name: DATABASE_URL
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.dbSecret }}
      key: uri
- name: GAME_AUTHORITY_SERVICE_TOKEN
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: game-authority-service-token
- name: GAME_AUTHORITY_CONTROL_TOKEN
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: game-authority-control-token
- name: GAME_AUTHORITY_EXECUTOR_TOKEN
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: game-authority-executor-token
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-authority.dev" -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Values.catalog.deployments.authority }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.authority }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "authority") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.authority }}
      offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.authority }}
        offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
        offscreen.dev/owner: offscreen-dev
        offscreen.rpg/profile: dev-slot
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.dev.security.pod" . | nindent 8 }}
      containers:
      - name: {{ .Values.catalog.containers.authority }}
        image: {{ .Values.bindings.images.authority | quote }}
        imagePullPolicy: {{ .Values.imagePullPolicy }}
        workingDir: {{ .Values.workingDirs.authority | quote }}
        command:
{{- toYaml .Values.commands.authority | nindent 10 }}
        ports:
          - name: http
            containerPort: {{ .Values.catalog.httpPorts.authority }}
        env:
          {{- include "offscreen-app.dev.env.authority" . | nindent 10 }}
        readinessProbe:
          tcpSocket:
            port: http
          periodSeconds: {{ .Values.readiness.periodSeconds }}
          timeoutSeconds: {{ .Values.readiness.timeoutSeconds }}
          failureThreshold: {{ .Values.readiness.authority.failureThreshold }}
        securityContext:
          {{- include "offscreen-app.dev.security.container" . | nindent 10 }}
        resources:
          requests:
            cpu: {{ .Values.resources.requests.cpu | quote }}
            memory: {{ .Values.resources.requests.authority.memory | quote }}
{{- end -}}

{{- define "offscreen-app.dev.env.control" -}}
- name: OFFSCREEN_DEV_SLOT
  value: {{ .Values.bindings.slotId | quote }}
- name: OFFSCREEN_DEV_WATCHED_COMPILATION
  value: "1"
- name: OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR
  value: {{ .Values.bindings.receiptDir | quote }}
- name: TEMPORAL_ADDRESS
  value: {{ .Values.bindings.temporalAddress | quote }}
- name: TEMPORAL_NAMESPACE
  value: {{ .Values.bindings.temporalNamespace | quote }}
- name: TEMPORAL_TASK_QUEUE
  value: {{ .Values.dev.temporalTaskQueues.control | quote }}
- name: GAME_AUTHORITY_ORIGIN
  value: {{ .Values.bindings.authorityOrigin | quote }}
- name: GAME_AUTHORITY_CONTROL_TOKEN
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: game-authority-control-token
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-control.dev" -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Values.catalog.deployments.control }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.control }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "control") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.control }}
      offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.control }}
        offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
        offscreen.dev/owner: offscreen-dev
        offscreen.rpg/profile: dev-slot
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.dev.security.pod" . | nindent 8 }}
      containers:
      - name: {{ .Values.catalog.containers.control }}
        image: {{ .Values.bindings.images.worker | quote }}
        imagePullPolicy: {{ .Values.imagePullPolicy }}
        workingDir: {{ .Values.workingDirs.control | quote }}
        command:
{{- toYaml .Values.commands.control | nindent 10 }}
        env:
          {{- include "offscreen-app.dev.env.control" . | nindent 10 }}
        securityContext:
          {{- include "offscreen-app.dev.security.container" . | nindent 10 }}
        resources:
          requests:
            cpu: {{ .Values.resources.requests.cpu | quote }}
            memory: {{ .Values.resources.requests.control.memory | quote }}
{{- end -}}

{{- define "offscreen-app.dev.env.executor" -}}
- name: OFFSCREEN_DEV_SLOT
  value: {{ .Values.bindings.slotId | quote }}
- name: OFFSCREEN_DEV_WATCHED_COMPILATION
  value: "1"
- name: OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR
  value: {{ .Values.bindings.receiptDir | quote }}
- name: TEMPORAL_ADDRESS
  value: {{ .Values.bindings.temporalAddress | quote }}
- name: TEMPORAL_NAMESPACE
  value: {{ .Values.bindings.temporalNamespace | quote }}
- name: TEMPORAL_TASK_QUEUE
  value: {{ .Values.dev.temporalTaskQueues.executor | quote }}
- name: GAME_AUTHORITY_ORIGIN
  value: {{ .Values.bindings.authorityOrigin | quote }}
- name: GAME_AUTHORITY_EXECUTOR_TOKEN
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.appSecret }}
      key: game-authority-executor-token
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-executor.dev" -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Values.catalog.deployments.executor }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.executor }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "executor") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.executor }}
      offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.executor }}
        offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
        offscreen.dev/owner: offscreen-dev
        offscreen.rpg/profile: dev-slot
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.dev.security.pod" . | nindent 8 }}
      containers:
      - name: {{ .Values.catalog.containers.executor }}
        image: {{ .Values.bindings.images.worker | quote }}
        imagePullPolicy: {{ .Values.imagePullPolicy }}
        workingDir: {{ .Values.workingDirs.executor | quote }}
        command:
{{- toYaml .Values.commands.executor | nindent 10 }}
        env:
          {{- include "offscreen-app.dev.env.executor" . | nindent 10 }}
        securityContext:
          {{- include "offscreen-app.dev.security.container" . | nindent 10 }}
        resources:
          requests:
            cpu: {{ .Values.resources.requests.cpu | quote }}
            memory: {{ .Values.resources.requests.executor.memory | quote }}
{{- end -}}

{{- define "offscreen-app.dev.env.relay" -}}
- name: OFFSCREEN_DEV_SLOT
  value: {{ .Values.bindings.slotId | quote }}
- name: OFFSCREEN_DEV_WATCHED_COMPILATION
  value: "1"
- name: OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR
  value: {{ .Values.bindings.receiptDir | quote }}
- name: DB_POOL_MAX
  value: {{ .Values.bindings.dbPoolMax | quote }}
{{- include "offscreen-app.env.s3" .Values.bindings.objectStorage | nindent 0 }}
- name: TEMPORAL_ADDRESS
  value: {{ .Values.bindings.temporalAddress | quote }}
- name: TEMPORAL_NAMESPACE
  value: {{ .Values.bindings.temporalNamespace | quote }}
- name: DATABASE_URL
  valueFrom:
    secretKeyRef:
      name: {{ .Values.bindings.dbSecret }}
      key: uri
{{- end -}}

{{- define "offscreen-app.doc.deployment.game-relay.dev" -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Values.catalog.deployments.relay }}
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: {{ .Values.catalog.deployments.relay }}
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  replicas: {{ include "offscreen-app.roleReplicas" (dict "ctx" . "role" "relay") }}
  selector:
    matchLabels:
      app: {{ .Values.catalog.deployments.relay }}
      offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  template:
    metadata:
      labels:
        app: {{ .Values.catalog.deployments.relay }}
        offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
        offscreen.dev/owner: offscreen-dev
        offscreen.rpg/profile: dev-slot
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      securityContext:
        {{- include "offscreen-app.dev.security.pod" . | nindent 8 }}
      containers:
      - name: {{ .Values.catalog.containers.relay }}
        image: {{ .Values.bindings.images.worker | quote }}
        imagePullPolicy: {{ .Values.imagePullPolicy }}
        workingDir: {{ .Values.workingDirs.relay | quote }}
        command:
{{- toYaml .Values.commands.relay | nindent 10 }}
        env:
          {{- include "offscreen-app.dev.env.relay" . | nindent 10 }}
        securityContext:
          {{- include "offscreen-app.dev.security.container" . | nindent 10 }}
        resources:
          requests:
            cpu: {{ .Values.resources.requests.cpu | quote }}
            memory: {{ .Values.resources.requests.relay.memory | quote }}
{{- end -}}


{{- define "offscreen-app.dev.env.agent-worker" -}}
- name: OFFSCREEN_AGENT_PROFILE
  value: "synthetic-e1"
- name: OFFSCREEN_AGENT_NAMESPACE
  value: {{ .Values.bindings.namespace | quote }}
- name: OFFSCREEN_AGENT_NAMESPACE_ID
  value: {{ .Values.bindings.agentWorker.namespaceId | quote }}
- name: OFFSCREEN_AGENT_ADDRESS
  value: {{ .Values.bindings.temporalAddress | quote }}
- name: OFFSCREEN_AGENT_QUEUE
  value: "agent-worker-e1-v1"
- name: OFFSCREEN_AGENT_POD_UID
  valueFrom:
    fieldRef:
      fieldPath: metadata.uid
- name: OFFSCREEN_AGENT_POD_NAME
  valueFrom:
    fieldRef:
      fieldPath: metadata.name
- name: OFFSCREEN_AGENT_BUNDLE_SHA256
  value: {{ .Values.bindings.agentWorker.bundleSha256 | quote }}
{{- end -}}

{{- define "offscreen-app.doc.deployment.agent-worker.dev" -}}
{{- $a := .Values.bindings.agentWorker -}}
{{- $fallback := eq (toString $a.memoryProfile) "fallback" -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: agent-worker
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: agent-worker
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  replicas: {{ int $a.replicas }}
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: agent-worker
      offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  template:
    metadata:
      labels:
        app: agent-worker
        offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
        offscreen.dev/owner: offscreen-dev
        offscreen.rpg/profile: dev-slot
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      terminationGracePeriodSeconds: 45
      securityContext:
        {{- include "offscreen-app.dev.security.pod" . | nindent 8 }}
      containers:
      - name: agent-worker
        image: {{ $a.ref | quote }}
        imagePullPolicy: Never
        workingDir: "/app/apps/agent-worker"
        command:
        - node
        - /app/apps/agent-worker/dist/main.js
        env:
          {{- include "offscreen-app.dev.env.agent-worker" . | nindent 10 }}
        securityContext:
          {{- include "offscreen-app.dev.security.container" . | nindent 10 }}
        startupProbe:
          httpGet:
            path: /startup
            port: 3003
          periodSeconds: 2
          timeoutSeconds: 1
          failureThreshold: 50
        readinessProbe:
          httpGet:
            path: /ready
            port: 3003
          periodSeconds: 2
          timeoutSeconds: 1
          failureThreshold: 1
        livenessProbe:
          httpGet:
            path: /live
            port: 3003
          periodSeconds: 10
          timeoutSeconds: 1
          failureThreshold: 3
        resources:
          requests:
            cpu: "100m"
            memory: {{ ternary "384Mi" "256Mi" $fallback | quote }}
          limits:
            cpu: "500m"
            memory: {{ ternary "768Mi" "512Mi" $fallback | quote }}
{{- end -}}

{{- define "offscreen-app.dev.env.api-foundation" -}}
- name: OFFSCREEN_API_FOUNDATION_PROFILE
  value: "synthetic-e1"
- name: OFFSCREEN_API_FOUNDATION_NAMESPACE
  value: {{ .Values.bindings.namespace | quote }}
- name: OFFSCREEN_API_FOUNDATION_NAMESPACE_ID
  value: {{ .Values.bindings.apiFoundation.namespaceId | quote }}
- name: OFFSCREEN_API_FOUNDATION_ADDRESS
  value: "temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7233"
- name: OFFSCREEN_API_FOUNDATION_QUEUE
  value: "agent-worker-e1-v1"
- name: OFFSCREEN_API_FOUNDATION_POD_UID
  valueFrom:
    fieldRef:
      fieldPath: metadata.uid
- name: OFFSCREEN_API_FOUNDATION_POD_NAME
  valueFrom:
    fieldRef:
      fieldPath: metadata.name
{{- end -}}

{{- define "offscreen-app.dev.probe.api-foundation" -}}
exec:
  command:
  - node
  - /app/apps/api/dist/src/foundation/health/probe.js
  - {{ .kind }}
{{- end -}}

{{- define "offscreen-app.doc.deployment.api-foundation.dev" -}}
{{- $f := .Values.bindings.apiFoundation -}}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api-foundation
  namespace: {{ .Values.bindings.namespace }}
  labels:
    app: api-foundation
    offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
    offscreen.dev/owner: offscreen-dev
    offscreen.rpg/profile: dev-slot
spec:
  replicas: {{ int $f.replicas }}
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app: api-foundation
      offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
  template:
    metadata:
      labels:
        app: api-foundation
        offscreen.dev/slot: {{ .Values.bindings.slotId | quote }}
        offscreen.dev/owner: offscreen-dev
        offscreen.rpg/profile: dev-slot
    spec:
      {{- include "offscreen-app.podSpecFlags" . | nindent 6 }}
      terminationGracePeriodSeconds: 30
      securityContext:
        {{- include "offscreen-app.dev.security.pod" . | nindent 8 }}
      containers:
      - name: api-foundation
        image: {{ $f.ref | quote }}
        imagePullPolicy: Never
        workingDir: "/app/apps/api"
        command:
        - node
        - --max-http-header-size=16384
        - /app/apps/api/dist/src/foundation/main.js
        env:
          {{- include "offscreen-app.dev.env.api-foundation" . | nindent 10 }}
        securityContext:
          {{- include "offscreen-app.dev.security.container" . | nindent 10 }}
        startupProbe:
          {{- include "offscreen-app.dev.probe.api-foundation" (dict "kind" "startup") | nindent 10 }}
          periodSeconds: 2
          timeoutSeconds: 2
          failureThreshold: 10
        readinessProbe:
          {{- include "offscreen-app.dev.probe.api-foundation" (dict "kind" "ready") | nindent 10 }}
          periodSeconds: 2
          timeoutSeconds: 2
          failureThreshold: 1
        livenessProbe:
          {{- include "offscreen-app.dev.probe.api-foundation" (dict "kind" "live") | nindent 10 }}
          periodSeconds: 10
          timeoutSeconds: 2
          failureThreshold: 3
        resources:
          requests:
            cpu: "100m"
            memory: "128Mi"
          limits:
            cpu: "500m"
            memory: "256Mi"
{{- end -}}
