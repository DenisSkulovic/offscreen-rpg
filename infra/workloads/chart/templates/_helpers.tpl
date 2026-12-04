{{- define "offscreen-app.labels" -}}
app.kubernetes.io/name: {{ .name }}
app.kubernetes.io/part-of: offscreen-app
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
offscreen.rpg/lab: disposable
{{- end -}}

{{- define "offscreen-app.podSecurity" -}}
runAsNonRoot: true
runAsUser: {{ .uid }}
runAsGroup: {{ .uid }}
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{- define "offscreen-app.containerSecurity" -}}
allowPrivilegeEscalation: false
capabilities:
  drop:
    - ALL
{{- end -}}
