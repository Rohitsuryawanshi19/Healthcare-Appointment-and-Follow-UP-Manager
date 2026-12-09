import React, { useState, useEffect } from 'react';
import {
  Activity,
  Plus,
  HeartPulse,
  Droplets,
  Thermometer,
  Scale,
  Wind,
  Moon,
  AlertTriangle,
  Trash2,
  ShieldCheck,
} from 'lucide-react';
import { patientService } from '../../services/patientService';
import { PageHeader } from '../../layouts/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Input } from '../../components/ui/Input';
import { Label } from '../../components/ui/Label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../components/ui/Dialog';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorState } from '../../components/ui/ErrorState';
import { EmptyState } from '../../components/ui/EmptyState';
import { useToast } from '../../components/ui/Toast';
import { PageTransition } from '../../components/ui/PageTransition';
import { VitalsTrendChart } from '../../components/monitoring/VitalsTrendChart';

const METRICS = [
  { key: 'blood_pressure', label: 'Blood Pressure', unit: 'mmHg', icon: HeartPulse, hasSecondary: true },
  { key: 'blood_glucose', label: 'Blood Glucose', unit: 'mg/dL', icon: Droplets },
  { key: 'heart_rate', label: 'Heart Rate', unit: 'bpm', icon: Activity },
  { key: 'oxygen_saturation', label: 'Oxygen Saturation', unit: '%', icon: Wind },
  { key: 'weight', label: 'Weight', unit: 'kg', icon: Scale },
  { key: 'temperature', label: 'Temperature', unit: '°C', icon: Thermometer },
  { key: 'sleep_hours', label: 'Sleep (Optional)', unit: 'hours', icon: Moon, optional: true },
  { key: 'activity_minutes', label: 'Activity (Optional)', unit: 'min', icon: Activity, optional: true },
];

export default function PatientHealthMonitoringPage() {
  const { toast } = useToast();
  const [measurements, setMeasurements] = useState([]);
  const [thresholds, setThresholds] = useState({});
  const [notice, setNotice] = useState('');
  const [selectedMetric, setSelectedMetric] = useState('blood_pressure');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showLogDialog, setShowLogDialog] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formState, setFormState] = useState({
    type: 'blood_pressure',
    value: '',
    secondaryValue: '',
    unit: 'mmHg',
    source: 'manual',
    recordedAt: '',
    context: '',
  });

  const loadMonitoring = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await patientService.getMonitoringData();
      setMeasurements(res.data?.measurements || []);
      setThresholds(res.data?.thresholds || {});
      setNotice(res.data?.notice || '');
    } catch (err) {
      setError(err.message || 'Failed to load health monitoring readings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMonitoring();
  }, []);

  const activeMetricMeta = METRICS.find((m) => m.key === selectedMetric) || METRICS[0];
  const metricMeasurements = measurements.filter((m) => m.type === selectedMetric);
  const flaggedCount = measurements.filter((m) => m.thresholdAlertTriggered).length;

  const handleOpenLogDialog = (metricKey = selectedMetric) => {
    const meta = METRICS.find((m) => m.key === metricKey) || METRICS[0];
    setFormState({
      type: meta.key,
      value: '',
      secondaryValue: '',
      unit: meta.unit,
      source: 'manual',
      recordedAt: new Date().toISOString().slice(0, 16),
      context: '',
    });
    setShowLogDialog(true);
  };

  const handleCreateMeasurement = async (e) => {
    e.preventDefault();
    const numericVal = Number(formState.value);
    if (!Number.isFinite(numericVal)) {
      toast({ title: 'Invalid reading', description: 'Enter a numeric measurement value.', variant: 'warning' });
      return;
    }

    const payload = {
      type: formState.type,
      value: numericVal,
      unit: formState.unit,
      source: formState.source,
      recordedAt: formState.recordedAt ? new Date(formState.recordedAt).toISOString() : undefined,
      context: formState.context.trim(),
    };

    if (formState.type === 'blood_pressure') {
      const secVal = Number(formState.secondaryValue);
      if (!Number.isFinite(secVal)) {
        toast({ title: 'Diastolic required', description: 'Enter diastolic blood pressure.', variant: 'warning' });
        return;
      }
      payload.secondaryValue = secVal;
    }

    setSaving(true);
    try {
      const res = await patientService.createMeasurement(payload);
      toast({
        title: res.data?.thresholdAlertTriggered ? 'Clinician Threshold Alert Triggered' : 'Reading Saved',
        description: res.message,
        variant: res.data?.thresholdAlertTriggered ? 'warning' : 'success',
      });
      setSelectedMetric(formState.type);
      setShowLogDialog(false);
      loadMonitoring();
    } catch (err) {
      toast({ title: 'Save Failed', description: err.message || 'Could not save reading.', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await patientService.deleteMeasurement(id);
      toast({ title: 'Removed', description: 'Measurement removed.', variant: 'info' });
      loadMonitoring();
    } catch (err) {
      toast({ title: 'Error', description: err.message || 'Delete failed.', variant: 'error' });
    }
  };

  if (loading) {
    return <LoadingState message="Loading health monitoring trends and clinician thresholds..." />;
  }

  if (error) {
    return <ErrorState title="Monitoring unavailable" description={error} onRetry={loadMonitoring} />;
  }

  return (
    <PageTransition className="space-y-6 pb-8">
      <PageHeader
        title="Health Monitoring"
        subtitle="Track manual, device, or imported vital readings alongside clinician-configured review thresholds."
        breadcrumbs={[{ label: 'Patient', href: '/patient/dashboard' }, { label: 'Health Monitoring' }]}
        actions={
          <Button variant="primary" size="md" onClick={() => handleOpenLogDialog()} leftIcon={<Plus className="h-4 w-4" />}>
            Log Measurement
          </Button>
        }
      />

      {/* Non-diagnostic clinical safety & threshold banner */}
      <Card className="border-slate-200 bg-slate-50/70">
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-slate-700">
            <ShieldCheck className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold text-slate-900">Informational Vitals Tracking</p>
              <p>{notice || 'Charts display recorded measurement dates, units, and sources. Alerts only fire on clinician-configured thresholds.'}</p>
            </div>
          </div>
          {flaggedCount > 0 && (
            <Badge variant="warning" className="gap-1">
              <AlertTriangle className="h-3.5 w-3.5" /> {flaggedCount} Threshold Alert{flaggedCount === 1 ? '' : 's'} for Clinician Review
            </Badge>
          )}
        </CardContent>
      </Card>

      {/* Metric selector pills */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {METRICS.map((metric) => {
          const Icon = metric.icon;
          const latest = measurements.find((m) => m.type === metric.key);
          const isSelected = selectedMetric === metric.key;
          const threshold = thresholds[metric.key];
          return (
            <button
              key={metric.key}
              type="button"
              onClick={() => setSelectedMetric(metric.key)}
              className={`text-left rounded-xl border p-3.5 transition-all ${
                isSelected
                  ? 'border-teal-600 bg-teal-50/50 ring-1 ring-teal-600'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">{metric.label}</span>
                <Icon className={`h-4 w-4 ${isSelected ? 'text-teal-700' : 'text-slate-400'}`} />
              </div>
              <p className="mt-2 text-lg font-bold text-slate-900">
                {latest
                  ? `${latest.value}${typeof latest.secondaryValue === 'number' ? `/${latest.secondaryValue}` : ''} ${latest.unit}`
                  : 'No data'}
              </p>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                <span>{latest ? latest.source : metric.optional ? 'Optional' : metric.unit}</span>
                {threshold && <span className="text-teal-700 font-medium">Threshold set</span>}
              </div>
            </button>
          );
        })}
      </div>

      {/* Trend Chart Card */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">{activeMetricMeta.label} Trend</CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              {thresholds[selectedMetric]
                ? `Clinician review threshold active${thresholds[selectedMetric].min != null ? ` • Min ${thresholds[selectedMetric].min}` : ''}${thresholds[selectedMetric].max != null ? ` • Max ${thresholds[selectedMetric].max}` : ''}`
                : 'No clinician threshold configured for this metric.'}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => handleOpenLogDialog(selectedMetric)} leftIcon={<Plus className="h-3.5 w-3.5" />}>
            Add {activeMetricMeta.label}
          </Button>
        </CardHeader>
        <CardContent>
          {metricMeasurements.length === 0 ? (
            <EmptyState
              title={`No ${activeMetricMeta.label.toLowerCase()} readings logged`}
              description="Record manual measurements or import device readings with units and context."
              actionLabel={`Log ${activeMetricMeta.label}`}
              onAction={() => handleOpenLogDialog(selectedMetric)}
            />
          ) : (
            <VitalsTrendChart
              measurements={metricMeasurements}
              metricLabel={activeMetricMeta.label}
              unit={metricMeasurements[0]?.unit || activeMetricMeta.unit}
              threshold={thresholds[selectedMetric] || null}
            />
          )}
        </CardContent>
      </Card>

      {/* Readings History Table/List */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recorded Measurements ({metricMeasurements.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {metricMeasurements.length === 0 ? (
            <p className="text-xs text-slate-500">No entries recorded for {activeMetricMeta.label} yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {metricMeasurements.map((item) => (
                <div key={item._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {item.value}
                        {typeof item.secondaryValue === 'number' ? `/${item.secondaryValue}` : ''} {item.unit}
                      </span>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {item.source}
                      </Badge>
                      {item.thresholdAlertTriggered && (
                        <Badge variant="warning" className="text-[10px]">
                          Threshold Alert: Clinician Review
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {new Date(item.recordedAt).toLocaleString()}
                      {item.context ? ` • Context: ${item.context}` : ''}
                    </p>
                    {item.thresholdAlertDetails && (
                      <p className="text-xs text-amber-800 mt-1">{item.thresholdAlertDetails}</p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(item._id)}
                    aria-label="Delete measurement"
                    className="text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Log Reading Dialog */}
      <Dialog open={showLogDialog} onOpenChange={setShowLogDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log Health Measurement</DialogTitle>
            <DialogDescription>
              Measurements store exact timestamps, units, and origin (manual, device, or imported).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateMeasurement} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="metric-type">Metric</Label>
                <select
                  id="metric-type"
                  value={formState.type}
                  onChange={(e) => {
                    const meta = METRICS.find((m) => m.key === e.target.value) || METRICS[0];
                    setFormState({ ...formState, type: meta.key, unit: meta.unit, secondaryValue: '' });
                  }}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                >
                  {METRICS.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label} ({m.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="metric-source">Data Source</Label>
                <select
                  id="metric-source"
                  value={formState.source}
                  onChange={(e) => setFormState({ ...formState, source: e.target.value })}
                  className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900"
                >
                  <option value="manual">Manual Entry</option>
                  <option value="device">Connected Device</option>
                  <option value="imported">Imported File / Portal</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="metric-value">
                  {formState.type === 'blood_pressure' ? 'Systolic' : 'Value'}
                </Label>
                <Input
                  id="metric-value"
                  type="number"
                  step="any"
                  required
                  placeholder="e.g. 120"
                  value={formState.value}
                  onChange={(e) => setFormState({ ...formState, value: e.target.value })}
                />
              </div>
              {formState.type === 'blood_pressure' && (
                <div>
                  <Label htmlFor="metric-diastolic">Diastolic</Label>
                  <Input
                    id="metric-diastolic"
                    type="number"
                    step="any"
                    required
                    placeholder="e.g. 80"
                    value={formState.secondaryValue}
                    onChange={(e) => setFormState({ ...formState, secondaryValue: e.target.value })}
                  />
                </div>
              )}
              <div>
                <Label htmlFor="metric-unit">Unit</Label>
                <Input
                  id="metric-unit"
                  required
                  value={formState.unit}
                  onChange={(e) => setFormState({ ...formState, unit: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="metric-recorded-at">Recorded Date & Time</Label>
                <Input
                  id="metric-recorded-at"
                  type="datetime-local"
                  value={formState.recordedAt}
                  onChange={(e) => setFormState({ ...formState, recordedAt: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="metric-context">Optional Context</Label>
                <Input
                  id="metric-context"
                  placeholder="e.g. Fasting morning reading, resting 5 min"
                  value={formState.context}
                  onChange={(e) => setFormState({ ...formState, context: e.target.value })}
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowLogDialog(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={saving}>
                Save Measurement
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageTransition>
  );
}
