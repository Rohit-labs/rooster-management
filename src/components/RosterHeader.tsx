'use client';

import { useState } from 'react';
import type { Roster } from '@/types/database';
import type { ConflictSummary } from '@/lib/api-client';
import {
  formatMonthLabel,
  shiftMonth,
  type RosterViewLens,
} from '@/lib/roster-view-helpers';

export type DashboardTab = RosterViewLens | 'CONFIG';

interface RosterHeaderProps {
  month: string;
  onMonthChange: (nextMonth: string) => void;
  roster: Roster | null;
  summary: ConflictSummary | null;
  activeTab: DashboardTab;
  onTabChange: (tab: DashboardTab) => void;
  conflictDrawerOpen: boolean;
  onToggleConflictDrawer: () => void;
  onGenerate: (preserveManualOverrides: boolean) => void;
  onPublish: () => void;
  onUnpublish: () => void;
  onExportCsv?: () => void;
  isBusy: boolean;
}

const LENS_TABS: Array<{ id: RosterViewLens; label: string }> = [
  { id: 'COMPANY', label: 'Company' },
  { id: 'POD', label: 'Pod' },
  { id: 'BRAND', label: 'Brand' },
  { id: 'PROCESS', label: 'Process' },
  { id: 'EMPLOYEE', label: 'Employee' },
];

export function RosterHeader({
  month,
  onMonthChange,
  roster,
  summary,
  activeTab,
  onTabChange,
  conflictDrawerOpen,
  onToggleConflictDrawer,
  onGenerate,
  onPublish,
  onUnpublish,
  onExportCsv,
  isBusy,
}: RosterHeaderProps) {
  const [preserveManual, setPreserveManual] = useState(true);

  const hasRoster = roster !== null;
  const isPublished = roster?.status === 'PUBLISHED';
  const criticalCount = summary?.critical ?? 0;
  const warningCount = summary?.unacknowledgedWarnings ?? 0;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      {/* Top Row: Brand, Month Switcher, Primary Actions */}
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Left: Title + Month Picker + Status */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
              SR
            </div>
            <div>
              <h1 className="text-sm font-semibold leading-tight text-slate-900">
                Smart Roster
              </h1>
              <p className="text-[11px] text-slate-500">
                Operations Scheduling Engine
              </p>
            </div>
          </div>

          <div className="h-6 w-px bg-slate-200" />

          {/* Month Switcher */}
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onMonthChange(shiftMonth(month, -1))}
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-50"
              aria-label="Previous month"
            >
              ←
            </button>
            <span className="min-w-[126px] px-2 text-center text-xs font-semibold text-slate-800">
              {formatMonthLabel(month)}
            </span>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onMonthChange(shiftMonth(month, 1))}
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-50"
              aria-label="Next month"
            >
              →
            </button>
          </div>

          {/* Roster Status Pill */}
          {!hasRoster ? (
            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
              Not Generated
            </span>
          ) : isPublished ? (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              Published
            </span>
          ) : (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
              Draft
            </span>
          )}
        </div>

        {/* Right: Action Buttons & Conflict Drawer Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          {hasRoster && (
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 select-none">
              <input
                type="checkbox"
                checked={preserveManual}
                onChange={(e) => setPreserveManual(e.target.checked)}
                disabled={isBusy}
                className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
              />
              <span>Keep manual edits</span>
            </label>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onGenerate(hasRoster ? preserveManual : false)}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50"
          >
            {isBusy
              ? 'Working...'
              : hasRoster
                ? 'Regenerate'
                : 'Generate Roster'}
          </button>

          {hasRoster && !isPublished && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onPublish}
              className="rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
            >
              Publish
            </button>
          )}

          {hasRoster && isPublished && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onUnpublish}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Revert to Draft
            </button>
          )}

          {hasRoster && onExportCsv && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onExportCsv}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Export CSV
            </button>
          )}

          {hasRoster && (
            <button
              type="button"
              onClick={onToggleConflictDrawer}
              className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                conflictDrawerOpen
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : criticalCount > 0
                    ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>Conflicts</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                  criticalCount > 0
                    ? 'bg-rose-600 text-white'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                {criticalCount}
              </span>
              {warningCount > 0 && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-white">
                  {warningCount}w
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Row: 5 View Lenses + Config Tab */}
      <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-2 overflow-x-auto border-t border-slate-100 px-4 sm:px-6">
        <nav className="flex items-center gap-1" aria-label="Roster views">
          {LENS_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`relative px-3 py-2.5 text-xs font-semibold transition ${
                  isActive
                    ? 'text-slate-900'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-slate-900" />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => onTabChange('CONFIG')}
          className={`relative shrink-0 px-3 py-2.5 text-xs font-semibold transition ${
            activeTab === 'CONFIG'
              ? 'text-slate-900'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          Config &amp; Rules
          {activeTab === 'CONFIG' && (
            <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-slate-900" />
          )}
        </button>
      </div>
    </header>
  );
}
