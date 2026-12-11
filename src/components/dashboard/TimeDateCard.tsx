import { useEffect, useState } from 'react';
import { Calendar, Clock, Moon, Sun, Sunrise, Sunset } from 'lucide-react';

interface TimeSnapshot {
  timeText: string;
  meridiem: string;
  weekday: string;
  dateText: string;
  daypartLabel: string;
  hour: number;
}

function getTimeSnapshot(now: Date): TimeSnapshot {
  const hour24 = now.getHours();
  const meridiem = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const hh = String(hour12).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');

  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(now);
  const dateText = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(now);

  let daypartLabel = 'Night';
  if (hour24 >= 5 && hour24 < 12) daypartLabel = 'Morning';
  else if (hour24 >= 12 && hour24 < 17) daypartLabel = 'Afternoon';
  else if (hour24 >= 17 && hour24 < 21) daypartLabel = 'Evening';

  return {
    timeText: `${hh}:${mm}:${ss}`,
    meridiem,
    weekday,
    dateText,
    daypartLabel,
    hour: hour24,
  };
}

function DaypartIcon({ hour }: { hour: number }) {
  if (hour >= 5 && hour < 12) return <Sunrise className="h-4 w-4 text-[#F5B74F]" />;
  if (hour >= 12 && hour < 17) return <Sun className="h-4 w-4 text-[#F5B74F]" />;
  if (hour >= 17 && hour < 21) return <Sunset className="h-4 w-4 text-[#5BA2FF]" />;
  return <Moon className="h-4 w-4 text-[#5BA2FF]" />;
}

export function TimeDateCard() {
  const [snapshot, setSnapshot] = useState<TimeSnapshot>(() => getTimeSnapshot(new Date()));

  useEffect(() => {
    const update = () => setSnapshot(getTimeSnapshot(new Date()));
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section
      aria-label="Current time and date"
      className="rounded-xl border border-[#343B48] bg-[#222630] px-3.5 py-2.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[#929DAD]">
            <Clock className="h-3.5 w-3.5 text-[#5BA2FF]" />
            <span>Local Time</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tracking-tight text-[#E8F0FF] tabular-nums">
              {snapshot.timeText}
            </span>
            <span className="font-mono text-xs font-semibold tracking-wider text-[#5BA2FF]">
              {snapshot.meridiem}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-end text-right shrink-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E8F0FF]">
            <DaypartIcon hour={snapshot.hour} />
            <span>{snapshot.daypartLabel}</span>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#E8F0FF] font-medium">
            <Calendar className="h-3.5 w-3.5 text-[#929DAD]" />
            <span>{snapshot.weekday}</span>
          </div>
          <div className="text-[11px] text-[#929DAD] tabular-nums">{snapshot.dateText}</div>
        </div>
      </div>
    </section>
  );
}
