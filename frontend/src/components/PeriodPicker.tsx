// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { useEffect, useRef, useState } from 'react';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';

// One month, or a whole year (month null: the year to date, or all of a past
// year), picked the same way on every page: arrows step a month (or a year)
// at a time, and the label opens a panel with the year and its twelve months,
// so any month is two taps away. Small enough for a phone.

export interface PickedPeriod { year: number; month: number | null; }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const PeriodPicker = ({ value, onChange, latest }: {
    value: PickedPeriod;
    onChange: (next: PickedPeriod) => void;
    // The last month that can be picked (the Dashboard stops at this month);
    // left out, any month can (Budget to Actual plans ahead)
    latest?: { year: number; month: number };
}) => {
    const [open, setOpen] = useState(false);
    const [shownYear, setShownYear] = useState(value.year);
    const box = useRef<HTMLDivElement>(null);
    const thisYear = new Date().getFullYear();

    useEffect(() => {
        if (!open) return;
        setShownYear(value.year);
        const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
        const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', away);
        document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', escape); };
    }, [open, value.year]);

    const index = (year: number, month: number) => year * 12 + month - 1;
    const tooLate = (year: number, month: number | null) =>
        !!latest && (month === null ? year > latest.year : index(year, month) > index(latest.year, latest.month));
    const yearName = (year: number) => (year === thisYear ? 'Year to date' : 'Full year');
    const label = value.month === null
        ? `${value.year} ${value.year === thisYear ? 'YTD' : ''}`.trim()
        : `${MONTHS[value.month - 1]} ${value.year}`;

    // A month steps a month (across years); a whole year steps a year
    const stepped = (by: number): PickedPeriod => {
        if (value.month === null) return { year: value.year + by, month: null };
        const next = index(value.year, value.month) + by;
        return { year: Math.floor(next / 12), month: (next % 12) + 1 };
    };
    const pick = (next: PickedPeriod) => { onChange(next); setOpen(false); };

    const arrow = 'p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 disabled:opacity-30 disabled:hover:bg-transparent';
    const cell = (selected: boolean) => `py-2 rounded-lg text-sm font-bold transition-colors disabled:opacity-30 disabled:hover:bg-transparent ${
        selected ? 'bg-blue-600 text-white' : 'text-gray-300 hover:bg-gray-800 hover:text-white'}`;

    return (
        <div ref={box} className="relative flex items-center gap-1">
            <button type="button" onClick={() => onChange(stepped(-1))} className={arrow}
                aria-label={value.month === null ? 'Previous year' : 'Previous month'}>
                <ChevronLeftIcon className="w-5 h-5" />
            </button>
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog"
                className="flex items-center justify-center gap-1 min-w-[7rem] px-3 py-1.5 rounded-lg bg-gray-800 border border-gray-700 text-sm font-bold text-white hover:border-gray-500">
                {label}<ChevronDownIcon className="w-4 h-4 text-gray-400" />
            </button>
            <button type="button" onClick={() => onChange(stepped(1))} disabled={tooLate(stepped(1).year, stepped(1).month)} className={arrow}
                aria-label={value.month === null ? 'Next year' : 'Next month'}>
                <ChevronRightIcon className="w-5 h-5" />
            </button>

            {open && (
                <div role="dialog" aria-label="Choose a month or year"
                    className="absolute right-0 top-full mt-2 z-50 w-64 bg-gray-900 border border-gray-700 rounded-xl shadow-2xl p-3">
                    <div className="flex items-center justify-between mb-2">
                        <button type="button" onClick={() => setShownYear(shownYear - 1)} className={arrow} aria-label="Earlier year">
                            <ChevronLeftIcon className="w-4 h-4" />
                        </button>
                        <span className="text-sm font-bold text-white">{shownYear}</span>
                        <button type="button" onClick={() => setShownYear(shownYear + 1)} disabled={tooLate(shownYear + 1, null)} className={arrow} aria-label="Later year">
                            <ChevronRightIcon className="w-4 h-4" />
                        </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                        {MONTHS.map((name, i) => (
                            <button key={name} type="button" disabled={tooLate(shownYear, i + 1)}
                                onClick={() => pick({ year: shownYear, month: i + 1 })}
                                className={cell(value.year === shownYear && value.month === i + 1)}>
                                {name}
                            </button>
                        ))}
                    </div>
                    <button type="button" disabled={tooLate(shownYear, null)} onClick={() => pick({ year: shownYear, month: null })}
                        className={`w-full mt-2 ${cell(value.year === shownYear && value.month === null)}`}>
                        {yearName(shownYear)}
                    </button>
                </div>
            )}
        </div>
    );
};

export default PeriodPicker;
