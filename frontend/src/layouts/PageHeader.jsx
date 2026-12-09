import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';

export function PageHeader({
  title,
  description,
  badge,
  breadcrumbs,
  actions,
  className,
}) {
  const renderBreadcrumbs = () => {
    if (!breadcrumbs) return null;
    if (Array.isArray(breadcrumbs)) {
      return (
        <nav aria-label="Breadcrumb" className="flex items-center flex-wrap text-xs text-slate-600 gap-1.5 font-medium">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.label || idx}>
                {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />}
                {crumb.to && !isLast ? (
                  <Link to={crumb.to} className="hover:text-teal-700 transition-colors focus-ring rounded">
                    {crumb.label}
                  </Link>
                ) : (
                  <span className={isLast ? 'text-slate-900 font-semibold' : undefined} aria-current={isLast ? 'page' : undefined}>
                    {crumb.label}
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </nav>
      );
    }
    return (
      <nav aria-label="Breadcrumb" className="flex items-center flex-wrap text-xs text-slate-600 gap-1.5 font-medium">
        {breadcrumbs}
      </nav>
    );
  };

  return (
    <div className={cn('flex flex-col gap-3 pb-6 border-b border-slate-200 mb-6', className)}>
      {renderBreadcrumbs()}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 leading-tight">
              {title}
            </h1>
            {badge && <div>{badge}</div>}
          </div>
          {description && (
            <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
              {description}
            </p>
          )}
        </div>

        {actions && <div className="flex items-center flex-wrap gap-2.5 shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
