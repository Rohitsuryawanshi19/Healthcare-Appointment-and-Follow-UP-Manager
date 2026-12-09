import React from 'react';
import { FileQuestion } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './Button';
import emptyAppointmentsImg from '../../assets/illustrations/empty-appointments.svg';

export function EmptyState({
  icon: Icon = FileQuestion,
  useIllustration = false,
  title = 'No records found',
  description = 'There are currently no items to display here.',
  actionLabel,
  onAction,
  className,
  children,
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center p-8 text-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/70',
        className
      )}
    >
      {useIllustration ? (
        <img
          src={emptyAppointmentsImg}
          alt=""
          aria-hidden="true"
          width={180}
          height={135}
          className="mb-4 h-32 w-auto object-contain"
        />
      ) : (
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 border border-teal-200/80 text-teal-700 mb-4">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </div>
      )}
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-1.5 text-sm text-slate-600 max-w-sm leading-relaxed">{description}</p>
      {actionLabel && onAction && (
        <Button onClick={onAction} size="sm" className="mt-5">
          {actionLabel}
        </Button>
      )}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
