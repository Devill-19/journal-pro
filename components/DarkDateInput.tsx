'use client';

import { useRef } from 'react';
import { Calendar } from 'lucide-react';

interface DarkDateInputProps {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  className?: string;
}

export default function DarkDateInput({
  value,
  onChange,
  required = false,
  className = '',
}: DarkDateInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = () => {
    const el = inputRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback to focus if browser blocks showPicker()
      }
    }
    el.focus();
  };

  return (
    <div className="relative flex items-center">
      <input
        ref={inputRef}
        type="date"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`jp-date-input w-full rounded-lg border border-zinc-800 bg-zinc-900 pr-9 pl-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none ${className}`}
      />
      <button
        type="button"
        onClick={openPicker}
        aria-label="Open calendar"
        className="absolute right-2.5 text-white hover:text-emerald-400 transition"
      >
        <Calendar className="w-4 h-4" />
      </button>
    </div>
  );
}
