{{/*
Expand the name of the chart.
*/}}
{{- define "s4sa-field.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "s4sa-field.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "s4sa-field.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "s4sa-field.labels" -}}
helm.sh/chart: {{ include "s4sa-field.chart" . }}
{{ include "s4sa-field.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "s4sa-field.selectorLabels" -}}
app.kubernetes.io/name: {{ include "s4sa-field.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use
*/}}
{{- define "s4sa-field.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "s4sa-field.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Name of the generated ConfigMap
*/}}
{{- define "s4sa-field.configMapName" -}}
{{- printf "%s-config" (include "s4sa-field.fullname" .) }}
{{- end }}

{{/*
Name of the Secret to reference (existingSecret takes precedence)
*/}}
{{- define "s4sa-field.secretName" -}}
{{- if .Values.secret.existingSecret }}
{{- .Values.secret.existingSecret }}
{{- else }}
{{- printf "%s-secret" (include "s4sa-field.fullname" .) }}
{{- end }}
{{- end }}
