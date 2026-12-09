import React from 'react';

const formatShortDate = (dt) =>
  new Date(dt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const formatFullDateTime = (dt) => new Date(dt).toLocaleString();

const SOURCE_LABELS = {
  manual: 'Manual',
  device: 'Device',
  imported: 'Imported',
};

const SOURCE_COLORS = {
  manual: '#0f766e',
  device: '#2563eb',
  imported: '#7c3aed',
};

export function VitalsTrendChart({
  measurements = [],
  metricLabel = 'Measurement',
  unit = '',
  threshold = null,
}) {
  const ordered = [...measurements]
    .filter((m) => typeof m.value === 'number' && !Number.isNaN(m.value))
    .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));

  if (ordered.length === 0) {
    return null;
  }

  const allValues = [];
  ordered.forEach((m) => {
    allValues.push(m.value);
    if (typeof m.secondaryValue === 'number') allValues.push(m.secondaryValue);
  });
  if (typeof threshold?.min === 'number') allValues.push(threshold.min);
  if (typeof threshold?.max === 'number') allValues.push(threshold.max);

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const pad = Math.max(2, (rawMax - rawMin) * 0.18 || 5);
  const yMin = Math.floor(rawMin - pad);
  const yMax = Math.ceil(rawMax + pad);
  const ySpan = Math.max(1, yMax - yMin);

  const width = 640;
  const height = 220;
  const ml = 46;
  const mr = 20;
  const mt = 16;
  const mb = 36;
  const plotW = width - ml - mr;
  const plotH = height - mt - mb;

  const xForIndex = (idx) => {
    if (ordered.length === 1) return ml + plotW / 2;
    return ml + (idx / (ordered.length - 1)) * plotW;
  };
  const yForValue = (val) => mt + plotH - ((val - yMin) / ySpan) * plotH;

  const primaryPoints = ordered.map((m, idx) => `${xForIndex(idx)},${yForValue(m.value)}`).join(' ');
  const hasSecondary = ordered.some((m) => typeof m.secondaryValue === 'number');
  const secondaryPoints = hasSecondary
    ? ordered
        .filter((m) => typeof m.secondaryValue === 'number')
        .map((m) => {
          const idx = ordered.indexOf(m);
          return `${xForIndex(idx)},${yForValue(m.secondaryValue)}`;
        })
        .join(' ')
    : '';

  return (
    <div className="space-y-3" data-testid="vitals-trend-chart">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span className="font-semibold text-slate-800">
          {metricLabel} ({unit || 'units'}) — {ordered.length} recorded reading{ordered.length === 1 ? '' : 's'}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          {Object.entries(SOURCE_LABELS).map(([key, label]) => (
            <span key={key} className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: SOURCE_COLORS[key] }}
              />
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-56 w-full min-w-[320px]"
          role="img"
          aria-label={`${metricLabel} trend chart in ${unit}`}
        >
          {/* Horizontal reference ticks */}
          {[0, 0.5, 1].map((ratio) => {
            const val = Math.round(yMin + ratio * ySpan);
            const y = yForValue(val);
            return (
              <g key={ratio}>
                <line x1={ml} x2={width - mr} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                <text x={ml - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                  {val}
                </text>
              </g>
            );
          })}

          {/* Clinician-configured thresholds only */}
          {typeof threshold?.max === 'number' && (
            <g>
              <line
                x1={ml}
                x2={width - mr}
                y1={yForValue(threshold.max)}
                y2={yForValue(threshold.max)}
                stroke="#dc2626"
                strokeWidth="1.5"
                strokeDasharray="6 4"
              />
              <text
                x={width - mr}
                y={yForValue(threshold.max) - 4}
                textAnchor="end"
                fontSize="10"
                fill="#dc2626"
              >
                Clinician max: {threshold.max} {unit}
              </text>
            </g>
          )}
          {typeof threshold?.min === 'number' && (
            <g>
              <line
                x1={ml}
                x2={width - mr}
                y1={yForValue(threshold.min)}
                y2={yForValue(threshold.min)}
                stroke="#d97706"
                strokeWidth="1.5"
                strokeDasharray="6 4"
              />
              <text
                x={width - mr}
                y={yForValue(threshold.min) + 12}
                textAnchor="end"
                fontSize="10"
                fill="#d97706"
              >
                Clinician min: {threshold.min} {unit}
              </text>
            </g>
          )}

          {/* Lines */}
          {ordered.length > 1 && (
            <polyline fill="none" stroke="#0f766e" strokeWidth="2.5" points={primaryPoints} />
          )}
          {hasSecondary && ordered.filter((m) => typeof m.secondaryValue === 'number').length > 1 && (
            <polyline
              fill="none"
              stroke="#64748b"
              strokeWidth="2"
              strokeDasharray="4 3"
              points={secondaryPoints}
            />
          )}

          {/* Data points with source color + date label */}
          {ordered.map((m, idx) => {
            const cx = xForIndex(idx);
            const cy = yForValue(m.value);
            const dtLabel = formatShortDate(m.recordedAt);
            const color = SOURCE_COLORS[m.source] || '#0f766e';
            const showDateLabel =
              ordered.length <= 6 || idx === 0 || idx === ordered.length - 1 || idx % 2 === 0;

            return (
              <g key={m._id || idx}>
                <circle cx={cx} cy={cy} r="5" fill={color} stroke="#ffffff" strokeWidth="1.5">
                  <title>
                    {`${m.value}${typeof m.secondaryValue === 'number' ? `/${m.secondaryValue}` : ''} ${m.unit || unit} • ${SOURCE_LABELS[m.source] || m.source} • ${formatFullDateTime(m.recordedAt)}`}
                  </title>
                </circle>
                {typeof m.secondaryValue === 'number' && (
                  <circle
                    cx={cx}
                    cy={yForValue(m.secondaryValue)}
                    r="4"
                    fill="#64748b"
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                )}
                {showDateLabel && (
                  <text x={cx} y={height - 12} textAnchor="middle" fontSize="10" fill="#64748b">
                    {dtLabel}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <p className="text-xs text-slate-500">
        Trend charts display recorded measurement dates, units ({unit || 'as entered'}), and sources. Chart patterns are informational only and do not constitute a diagnosis.
      </p>
    </div>
  );
}
