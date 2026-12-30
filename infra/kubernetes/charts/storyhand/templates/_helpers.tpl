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
