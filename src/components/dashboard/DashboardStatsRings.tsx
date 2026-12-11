import type { RelationshipStats } from '../../store/KitsuContext';

interface DashboardStatsRingsProps {
  conversationsCount: number;
  memoriesCount: number;
  enabledMemoriesCount: number;
  relationship: RelationshipStats;
}

interface RingMeterProps {
  label: string;
  centerValue: string;
  subValue?: string;
  pct: number;
  strokeColor: string;
}

function RingMeter({ label, centerValue, subValue, pct, strokeColor }: RingMeterProps) {
  const size = 50;
  const stroke = 3.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, pct));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex flex-col items-center justify-center text-center gap-1.5 py-0.5">
      <div className="relative flex h-[50px] w-[50px] items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#2B3240"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-500 ease-out"
          />
        </svg>
        <span className="absolute font-mono text-[11px] font-semibold text-[#E8F0FF] tabular-nums">
          {centerValue}
        </span>
      </div>

      <div className="min-w-0 leading-tight">
        <div className="text-[11px] font-medium text-[#929DAD] truncate">{label}</div>
        {subValue && (
          <div className="font-mono text-[10px] text-[#6F7B8F] tabular-nums">{subValue}</div>
        )}
      </div>
    </div>
  );
}

export function DashboardStatsRings({
  conversationsCount,
  memoriesCount,
  enabledMemoriesCount,
  relationship,
}: DashboardStatsRingsProps) {
  const convPct = conversationsCount > 0 ? Math.min(100, Math.max(14, conversationsCount * 12)) : 6;
  const memPct =
    memoriesCount > 0 ? Math.min(100, Math.round((enabledMemoriesCount / memoriesCount) * 100)) : 6;

  return (
    <section
      aria-label="Workspace statistics"
      className="rounded-xl border border-[#343B48] bg-[#222630] px-2.5 py-2"
    >
      <div className="grid grid-cols-3 divide-x divide-[#343B48]/80">
        <RingMeter
          label="Conversations"
          centerValue={String(conversationsCount)}
          pct={convPct}
          strokeColor="#368BFF"
        />
        <RingMeter
          label="Memories"
          centerValue={`${enabledMemoriesCount}/${memoriesCount}`}
          pct={memPct}
          strokeColor="#42C98A"
        />
        <RingMeter
          label="Relationship"
          centerValue={`Lv.${relationship.level}`}
          subValue={`${relationship.progressPct}%`}
          pct={relationship.progressPct}
          strokeColor="#5BA2FF"
        />
      </div>
    </section>
  );
}
