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

{{- /* Stripe's settings, for the API, the billing repair and a Worker with the role billing only
(WL-21). Takes the chart's root and the names of the settings the workload reads. */}}
{{- define "storyhand.billing" -}}
{{- range .keys }}
- name: {{ . }}
  valueFrom: {secretKeyRef: {name: {{ $.root.Values.secrets.billing }}, key: {{ . }}}}
{{- end }}
{{- end -}}

{{- /* The names of a Worker's roles, separated by commas; `all` is every role of the release (WL-55).
Takes the chart's root and the Worker's entry. */}}
{{- define "storyhand.rolesOf" -}}
{{- if eq (toString .worker.roles) "all" -}}
story-play{{ if .root.Values.billing.enabled }},billing{{ end }}
{{- else -}}
{{- join "," .worker.roles -}}
{{- end -}}
{{- end -}}

{{- /* The name of a Worker's Pods, and of its Deployment where the controller does not run it
(WL-61). Takes the chart's root and the Worker's entry. */}}
{{- define "storyhand.workerName" -}}
{{- if has "story-play" (splitList "," (include "storyhand.rolesOf" .)) }}worker{{ else }}worker-{{ .worker.name }}{{ end -}}
{{- end -}}

{{- /* Refuses a list of Workers that cannot run the release's roles (WL-58). Takes the chart's
root. $compiled are the roles that the Worker has: a new one is named here. */}}
{{- define "storyhand.checkWorkers" -}}
{{- $compiled := list "story-play" "billing" }}
{{- $names := list }}
{{- $placed := list }}
{{- range $worker := .Values.workers }}
{{- if has $worker.name $names }}{{ fail (printf "workers: two Workers are named %s: give each a name of its own" $worker.name) }}{{ end }}
{{- $names = append $names $worker.name }}
{{- if not $worker.roles }}{{ fail (printf "workers: %s has no role" $worker.name) }}{{ end }}
{{- $own := list }}
{{- range $role := splitList "," (include "storyhand.rolesOf" (dict "root" $ "worker" $worker)) }}
{{- if not (has $role $compiled) }}{{ fail (printf "workers: %s names the unknown role %s" $worker.name $role) }}{{ end }}
{{- if has $role $own }}{{ fail (printf "workers: %s names the role %s twice" $worker.name $role) }}{{ end }}
{{- if and (eq $role "billing") (not $.Values.billing.enabled) }}{{ fail (printf "workers: %s names the role billing, but billing is off: set billing.enabled=true, or remove the role" $worker.name) }}{{ end }}
{{- $own = append $own $role }}
{{- /* Temporal gives new work of a versioned queue to one deployment only. */}}
{{- if and (eq $role "story-play") (has $role $placed) }}{{ fail "workers: the role story-play is in exactly one Worker" }}{{ end }}
{{- $placed = append $placed $role }}
{{- end }}
{{- if has "story-play" $own }}
{{- /* Another name is another deployment to Temporal, and the network rules select this one. */}}
{{- if ne $worker.name "worker" }}{{ fail "workers: the Worker with story-play is named worker" }}{{ end }}
{{- if not $worker.resources }}{{ fail (printf "workers: %s has no resources" $worker.name) }}{{ end }}
{{- end }}
{{- end }}
{{- if not (has "story-play" $placed) }}{{ fail "workers: the role story-play is in no Worker: add it to the roles of a Worker" }}{{ end }}
{{- if and .Values.billing.enabled (not (has "billing" $placed)) }}{{ fail "workers: the role billing is in no Worker: add it to the roles of a Worker, or set billing.enabled=false" }}{{ end }}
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
