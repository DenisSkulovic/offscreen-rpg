{{- /* The namespaces this definition creates, as a list of names. */}}
{{- define "base.namespaces" -}}
{{- $ns := list .Values.namespaces.apps .Values.namespaces.edge -}}
{{- if not .Values.certManagerProvided }}{{ $ns = append $ns .Values.namespaces.certManager }}{{ end -}}
{{- if .Values.enabled.postgres }}{{ $ns = append $ns .Values.namespaces.postgres }}{{ $ns = append $ns .Values.namespaces.cnpg }}{{ end -}}
{{- if .Values.enabled.telemetry }}{{ $ns = append $ns .Values.namespaces.telemetry }}{{ end -}}
{{- if .Values.enabled.temporal }}{{ $ns = append $ns .Values.namespaces.temporal }}{{ end -}}
{{- if .Values.enabled.workerController }}{{ $ns = append $ns .Values.namespaces.workerController }}{{ end -}}
{{- if .Values.enabled.redis }}{{ $ns = append $ns .Values.namespaces.redis }}{{ end -}}
{{- if .Values.enabled.rabbitmq }}{{ $ns = append $ns .Values.namespaces.rabbitmq }}{{ $ns = append $ns .Values.namespaces.rabbitmqOperator }}{{ end -}}
{{- toJson (uniq $ns) -}}
{{- end -}}
