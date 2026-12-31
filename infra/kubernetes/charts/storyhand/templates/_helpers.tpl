{{- define "storyhand.labels" -}}
app.kubernetes.io/name: {{ .name }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/part-of: storyhand
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
{{- end -}}

{{- define "storyhand.image" -}}
{{- $digest := required (printf "images.%s is required (sha256 digest)" .name) (index .root.Values.images .name) -}}
{{- if not (hasPrefix "sha256:" $digest) }}{{ fail (printf "images.%s must be a sha256 digest" .name) }}{{ end -}}
{{ required "images.registry is required" .root.Values.images.registry }}/storyhand-{{ .name }}@{{ $digest }}
{{- end -}}

{{- define "storyhand.podSecurity" -}}
runAsNonRoot: true
runAsUser: {{ .uid }}
runAsGroup: {{ .uid }}
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{- define "storyhand.containerSecurity" -}}
allowPrivilegeEscalation: false
capabilities:
  drop: [ALL]
{{- end -}}

{{- /* Telemetry export is on only where the environment names an endpoint (WL-12). */}}
{{- define "storyhand.telemetry" -}}
{{- if .Values.telemetry.endpoint }}
- name: OTEL_SDK_DISABLED
  value: "false"
- name: OTEL_EXPORTER_OTLP_ENDPOINT
  value: {{ .Values.telemetry.endpoint | quote }}
- name: DEPLOYMENT_ENVIRONMENT
  value: {{ .Values.environment | quote }}
{{- else }}
- name: OTEL_SDK_DISABLED
  value: "true"
{{- end }}
{{- end -}}

{{- /* Stripe's settings, for the API and the billing repair only (WL-21). Takes the chart's
root and the names of the settings the workload reads. */}}
{{- define "storyhand.billing" -}}
{{- range .keys }}
- name: {{ . }}
  valueFrom: {secretKeyRef: {name: {{ $.root.Values.secrets.billing }}, key: {{ . }}}}
{{- end }}
{{- end -}}

{{- /* Refuses a list of Workers that cannot run the release's roles (WL-58). Takes the chart's
root. $roles are the roles of the release: a new one is named here. */}}
{{- define "storyhand.checkWorkers" -}}
{{- $roles := list "story-play" }}
{{- $placed := list }}
{{- range $worker := .Values.workers }}
{{- if not $worker.roles }}{{ fail (printf "workers: %s has no role" $worker.name) }}{{ end }}
{{- if not $worker.resources }}{{ fail (printf "workers: %s has no resources" $worker.name) }}{{ end }}
{{- $own := list }}
{{- range $role := $worker.roles }}
{{- if not (has $role $roles) }}{{ fail (printf "workers: %s names the unknown role %s" $worker.name $role) }}{{ end }}
{{- if has $role $own }}{{ fail (printf "workers: %s names the role %s twice" $worker.name $role) }}{{ end }}
{{- $own = append $own $role }}
{{- /* Temporal gives new work of a versioned queue to one deployment only. */}}
{{- if and (eq $role "story-play") (has $role $placed) }}{{ fail "workers: the role story-play is in exactly one Worker" }}{{ end }}
{{- $placed = append $placed $role }}
{{- end }}
{{- /* Another name is another deployment to Temporal, and the network rules select this one. */}}
{{- if and (has "story-play" $own) (ne $worker.name "worker") }}{{ fail "workers: the Worker with story-play is named worker" }}{{ end }}
{{- end }}
{{- range $role := $roles }}
{{- if not (has $role $placed) }}{{ fail (printf "workers: the role %s is in no Worker" $role) }}{{ end }}
{{- end }}
{{- end -}}

{{- define "storyhand.rollout" -}}
type: RollingUpdate
rollingUpdate:
  maxSurge: 1
  maxUnavailable: 0
{{- end -}}

{{- /* The bucket that the API and the Worker share, and a program's login to it (OS-4). Takes the
name of the Secret. */}}
{{- define "storyhand.objectStorage" -}}
{{- $secret := . -}}
{{- range $env, $key := dict "OBJECT_STORAGE_BUCKET" "bucket" "OBJECT_STORAGE_REGION" "region" "OBJECT_STORAGE_ENDPOINT" "endpoint" "OBJECT_STORAGE_FORCE_PATH_STYLE" "forcePathStyle" "AWS_ACCESS_KEY_ID" "accessKeyId" "AWS_SECRET_ACCESS_KEY" "secretAccessKey" }}
- name: {{ $env }}
  valueFrom: {secretKeyRef: {name: {{ $secret }}, key: {{ $key }}}}
{{- end }}
{{- end }}
