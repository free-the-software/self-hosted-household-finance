// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowPathIcon, ChevronRightIcon, XMarkIcon } from '@heroicons/react/24/outline';
import api from '../api';
import PeriodPicker from './PeriodPicker';

// The Dashboard: a month, or the year to date, at a glance (finance/dashboard.py, /api/dashboard/),
// with net worth from /api/net-worth/. Every figure is counted the way Budget
// to Actual and the Accounts page count it, so the pages agree.

// Chart colours, checked for colour-blind separation and contrast on the
// app's dark background: this month blue (as on Accounts), last month red,
// its area filled at half strength
const THIS_MONTH = '#3987e5';
const LAST_MONTH = '#e66767';
const GRID = '#374151';
const AXIS_TEXT = '#9ca3af';
const SURFACE = '#111827';

interface Month { income: string; expenses: string; net: string; savings_rate: string | null; income_budget: string; expense_budget: string; }
interface BudgetRow { category: string; budget: string; spent: string; subcategory_ids: number[]; last_month_by_today?: string; last_month_total?: string; }
// Running totals of spending, this period beside the one before: by day for a month, by month for the year to date
interface Spending { unit: 'day' | 'month'; current: string[]; previous: string[]; length: number; spent: string; previous_by_now: string; previous_total: string; }
interface Period { year: number; month: number | null; year_to_date: boolean; end: string; is_current: boolean; }
interface Recent { id: number; date: string; description: string; amount: string; subcategory_name?: string | null; account_name: string; splits?: unknown[]; linked_transaction?: number | null; }
interface Upcoming { id: number; name: string; amount: string; date: string; account_name: string; subcategory_name: string | null; }
interface Overview { today: string; period: Period; month: Month; budget: Record<'EXP' | 'INC', BudgetRow[]>; spending: Spending; recent: Recent[]; upcoming: Upcoming[]; }
interface NetPoint { date: string; net_worth: string; }

const money = (value: number, cents = false) => value.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0,
});
const compact = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
const asDate = (iso: string) => new Date(iso + 'T00:00:00');
const shortDate = (iso: string) => asDate(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLong = (year: number, month: number) => new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' });

// The words a period is shown with, and how it compares with the one before
interface PeriodWords {
    name: string;           // "December 2026", "2026 year to date", "All of 2025"
    current: string;        // the chart's line: "This month", "November", "2026"
    previous: string;       // "Last month", "October", "2025"
    unitWord: string;       // "last month" or "last year", after "by Dec 23"
    previousWhole: string;  // "November", "2025": the whole period before
    sameDay: string;        // the day before's period is counted to, for a fair comparison
}
const wordsFor = (p: Period): PeriodWords => {
    const end = asDate(p.end);
    if (p.year_to_date) {
        const lastYear = new Date(end.getFullYear() - 1, end.getMonth() + 1, 0);
        const same = new Date(lastYear.getFullYear(), end.getMonth(), Math.min(end.getDate(), lastYear.getDate()));
        return {
            name: p.is_current ? `${p.year} year to date` : `All of ${p.year}`,
            current: String(p.year), previous: String(p.year - 1), unitWord: 'last year',
            previousWhole: String(p.year - 1), sameDay: iso(same),
        };
    }
    const before = new Date(p.year, p.month! - 1, 0);
    const same = new Date(before.getFullYear(), before.getMonth(), Math.min(end.getDate(), before.getDate()));
    return {
        name: `${monthLong(p.year, p.month!)} ${p.year}`,
        current: p.is_current ? 'This month' : monthLong(p.year, p.month!),
        previous: p.is_current ? 'Last month' : before.toLocaleDateString('en-US', { month: 'long' }),
        unitWord: 'last month', previousWhole: before.toLocaleDateString('en-US', { month: 'long' }), sameDay: iso(same),
    };
};

const RANGES: [string, string, number | null][] = [['1M', '1 month', 1], ['3M', '3 months', 3], ['1Y', '1 year', 12], ['ALL', 'All', null]];

const Card = ({ title, aside, action, children }: { title: string; aside?: ReactNode; action?: ReactNode; children: ReactNode }) => (
    <section className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
        <header className="px-5 py-4 border-b border-gray-800 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-white font-bold">
                {title}{aside && <span className="ml-2 text-sm font-normal text-gray-400">{aside}</span>}
            </h2>
            {action}
        </header>
        <div className="p-5">{children}</div>
    </section>
);

const SeeAll = ({ to, children }: { to: string; children: ReactNode }) => (
    <Link to={to} className="text-xs font-bold text-blue-400 hover:text-blue-300 flex items-center gap-0.5">
        {children}<ChevronRightIcon className="w-3.5 h-3.5" />
    </Link>
);

const Tile = ({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'good' | 'bad' }) => (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{label}</p>
        <p className={`text-2xl font-bold font-mono mt-1 ${tone === 'good' ? 'text-green-400' : tone === 'bad' ? 'text-red-400' : 'text-white'}`}>{value}</p>
        {note && <p className="text-xs text-gray-500 mt-1">{note}</p>}
    </div>
);

// --- Spending, this period beside the one before ---
const SpendingTooltip = ({ active, payload, words }: any) => {
    if (!active || !payload?.length) return null;
    const row = payload[0].payload;
    return (
        <div className="bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs shadow-xl">
            <p className="text-gray-400 mb-1">{row.label}</p>
            {row.current !== null && <p className="text-white font-mono"><span className="inline-block w-3 h-0.5 align-middle mr-1.5" style={{ background: THIS_MONTH }} />{words.current} {money(row.current, true)}</p>}
            {row.previous !== null && <p className="text-gray-300 font-mono"><span className="inline-block w-3 h-0.5 align-middle mr-1.5" style={{ background: LAST_MONTH }} />{words.previous} {money(row.previous, true)}</p>}
        </div>
    );
};

const SpendingChart = ({ spending, period }: { spending: Spending; period: Period }) => {
    const words = wordsFor(period);
    const byMonth = spending.unit === 'month';
    const length = Math.max(spending.length, spending.previous.length);
    const rows = Array.from({ length }, (_, i) => ({
        label: byMonth ? MONTH_ABBR[i] : `Day ${i + 1}`,
        current: i < spending.current.length ? Number(spending.current[i]) : null,
        previous: i < spending.previous.length ? Number(spending.previous[i]) : null,
    }));
    const lastIndex = spending.current.length - 1;
    const spent = Number(spending.spent);
    const before = Number(spending.previous_by_now);
    const difference = spent - before;
    // Mid-period, compare with the period before up to the same day; a finished one with the whole of it
    const against = period.is_current ? `by this day ${words.unitWord}` : `in ${words.previousWhole}`;
    return (
        <>
            <p className="text-sm text-gray-300 mb-3">
                {difference === 0 ? 'The same as' : `${money(Math.abs(difference))} ${difference > 0 ? 'more than' : 'less than'}`} {against}
                <span className="text-gray-500"> ({money(before)}{period.is_current ? `; ${money(Number(spending.previous_total))} in all of ${words.previousWhole}` : ''})</span>
            </p>
            <div className="h-56" role="img"
                aria-label={`Spending ${money(spent)} in ${words.name}, against ${money(before)} ${against}.`}>
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                        <CartesianGrid stroke={GRID} strokeDasharray="2 4" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: AXIS_TEXT, fontSize: 11 }} tickLine={false} axisLine={{ stroke: GRID }}
                            interval="preserveStartEnd" minTickGap={20} />
                        <YAxis tickFormatter={compact} tick={{ fill: AXIS_TEXT, fontSize: 11 }} tickLine={false} axisLine={false} width={56} />
                        <Tooltip content={<SpendingTooltip words={words} />} cursor={{ stroke: '#6b7280', strokeWidth: 1 }} />
                        <Area type="monotone" dataKey="previous" stroke={LAST_MONTH} strokeWidth={2} fill={LAST_MONTH} fillOpacity={0.5}
                            activeDot={{ r: 4, fill: LAST_MONTH, stroke: SURFACE, strokeWidth: 2 }} isAnimationActive={false} connectNulls={false} />
                        <Line type="monotone" dataKey="current" stroke={THIS_MONTH} strokeWidth={2} connectNulls={false} isAnimationActive={false}
                            activeDot={{ r: 5, fill: THIS_MONTH, stroke: SURFACE, strokeWidth: 2 }}
                            // Only the latest point is marked
                            dot={(props: any) => props.index === lastIndex
                                ? <circle key="latest" cx={props.cx} cy={props.cy} r={5} fill={THIS_MONTH} stroke={SURFACE} strokeWidth={2} />
                                : <g key={props.index} />} />
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-4 mt-2 text-xs text-gray-400" aria-hidden="true">
                <span className="flex items-center gap-1.5"><svg width="18" height="4"><line x1="0" y1="2" x2="18" y2="2" stroke={THIS_MONTH} strokeWidth="2" /></svg>{words.current}</span>
                <span className="flex items-center gap-1.5"><svg width="18" height="4"><line x1="0" y1="2" x2="18" y2="2" stroke={LAST_MONTH} strokeWidth="2" /></svg>{words.previous}</span>
            </div>
        </>
    );
};

// --- Budget, by category: expenses (spent) or income (received) ---
const BudgetBars = ({ rows, income, onOpen }: { rows: BudgetRow[]; income: boolean; onOpen: (row: BudgetRow) => void }) => {
    const [all, setAll] = useState(false);
    const shown = all ? rows : rows.slice(0, 6);
    if (!rows.length) return <p className="text-sm text-gray-500">{income ? 'No income budgeted or received in this period.' : 'Nothing budgeted or spent in this period.'}</p>;
    return (
        <ul className="-mx-2 space-y-1">
            {shown.map(row => {
                const budget = Number(row.budget), spent = Number(row.spent);
                const over = budget > 0 && spent > budget;
                // Never below empty: refunds can outweigh spending (spent comes out negative),
                // and a negative width is ignored by the browser, which then fills the bar
                const share = Math.max(0, budget > 0 ? Math.min(spent / budget, 1) : spent > 0 ? 1 : 0);
                const left = budget - spent;
                return (
                    <li key={row.category}>
                        {/* The whole row opens the transactions behind its total */}
                        <button type="button" onClick={() => onOpen(row)} title={`See the transactions in ${row.category}`}
                            className="w-full text-left block rounded-lg px-2 py-2 hover:bg-gray-800/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500">
                        <div className="flex justify-between text-sm gap-3">
                            <span className="text-white truncate">{row.category}</span>
                            <span className="text-gray-400 shrink-0">{budget > 0 ? `${money(budget)} budget` : 'Not budgeted'}</span>
                        </div>
                        <div className="h-2 bg-gray-800 rounded-full mt-1.5 overflow-hidden"
                            role="meter" aria-valuemin={0} aria-valuemax={Math.max(budget, spent)} aria-valuenow={Math.max(spent, 0)}
                            aria-label={`${row.category} ${income ? 'received' : 'spent'}`}>
                            {/* Spending: green with room to spare, yellow from 90% of the budget up to
                                exactly on it (nothing left), red over, and red when spent with no budget at
                                all. Income: more than budgeted is good news; income not budgeted stays blue */}
                            <div className={`h-full rounded-full ${income
                                ? (over ? 'bg-green-500' : 'bg-blue-500')
                                : over || budget <= 0 ? 'bg-red-500' : spent >= budget * 0.9 ? 'bg-yellow-400' : 'bg-green-500'}`}
                                style={{ width: `${share * 100}%` }} />
                        </div>
                        <div className="flex justify-between text-xs mt-1 gap-3">
                            <span className="text-gray-300 font-mono">
                                {!income && spent < 0 ? `${money(-spent)} refunded` : `${money(spent)} ${income ? 'received' : 'spent'}`}
                            </span>
                            {budget > 0 && (
                                <span className={`font-mono ${over ? `${income ? 'text-green-400' : 'text-red-400'} font-bold` : 'text-gray-400'}`}>
                                    {income
                                        ? (over ? `${money(-left)} above budget` : `${money(left)} left`)
                                        : (over ? `${money(-left)} over` : `${money(left)} left`)}
                                </span>
                            )}
                            {/* Spent with no budget at all: all of it is unplanned */}
                            {budget <= 0 && !income && spent > 0 && (
                                <span className="font-mono text-red-400 font-bold">{money(spent)} unbudgeted</span>
                            )}
                        </div>
                        </button>
                    </li>
                );
            })}
            {rows.length > 6 && (
                <li><button onClick={() => setAll(!all)} className="text-xs font-bold text-blue-400 hover:text-blue-300">
                    {all ? 'Show fewer' : `Show all ${rows.length}`}
                </button></li>
            )}
        </ul>
    );
};

// --- Net worth over a range ---
const NetWorthTooltip = ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const row = payload[0].payload;
    return (
        <div className="bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs shadow-xl">
            <p className="text-gray-400 mb-1">{asDate(row.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>
            <p className="text-white font-bold font-mono">{money(row.net)}</p>
        </div>
    );
};

const NetWorthCard = () => {
    const [range, setRange] = useState('3M');
    const [points, setPoints] = useState<NetPoint[] | null>(null);
    useEffect(() => {
        const months = RANGES.find(([key]) => key === range)?.[2];
        const start = new Date();
        if (months) start.setMonth(start.getMonth() - months);
        setPoints(null);
        api.get('/net-worth/', { params: months ? { start: iso(start) } : {} })
            .then(res => setPoints(res.data.points || []))
            .catch(() => setPoints([]));
    }, [range]);
    const rows = useMemo(() => (points || []).map(p => ({ date: p.date, net: Number(p.net_worth) })), [points]);
    const latest = rows[rows.length - 1]?.net ?? 0;
    const change = rows.length > 1 ? latest - rows[0].net : 0;
    return (
        <Card title="Net worth" aside={rows.length ? money(latest) : undefined}
            action={
                <div className="flex bg-gray-950 rounded-lg p-1 border border-gray-800" role="group" aria-label="Net worth range">
                    {RANGES.map(([key, label]) => (
                        <button key={key} onClick={() => setRange(key)} aria-pressed={range === key} title={label}
                            className={`px-2.5 py-1 rounded text-xs font-bold ${range === key ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300'}`}>{key}</button>
                    ))}
                </div>
            }>
            {points === null ? <p className="text-sm text-gray-500 h-56">Loading...</p>
                : rows.length < 2 ? <p className="text-sm text-gray-500 py-8 text-center">Not enough history to draw a chart yet.</p> : (
                    <>
                        <p className="text-sm mb-3">
                            <span className={change >= 0 ? 'text-green-400' : 'text-red-400'}>{change >= 0 ? '▲' : '▼'} {money(Math.abs(change))}</span>
                            <span className="text-gray-500"> over {RANGES.find(([key]) => key === range)?.[1].toLowerCase()}</span>
                        </p>
                        <div className="h-56" role="img" aria-label={`Net worth ${money(latest)}, ${change >= 0 ? 'up' : 'down'} ${money(Math.abs(change))} over the range.`}>
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                                    <defs>
                                        <linearGradient id="netFill" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="0%" stopColor={THIS_MONTH} stopOpacity={0.25} />
                                            <stop offset="100%" stopColor={THIS_MONTH} stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid stroke={GRID} strokeDasharray="2 4" vertical={false} />
                                    <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fill: AXIS_TEXT, fontSize: 11 }} tickLine={false}
                                        axisLine={{ stroke: GRID }} minTickGap={28} />
                                    <YAxis tickFormatter={compact} tick={{ fill: AXIS_TEXT, fontSize: 11 }} tickLine={false} axisLine={false} width={56}
                                        domain={['auto', 'auto']} />
                                    {rows.some(r => r.net < 0) && <ReferenceLine y={0} stroke="#6b7280" />}
                                    <Tooltip content={<NetWorthTooltip />} cursor={{ stroke: '#6b7280', strokeWidth: 1 }} />
                                    <Area type="monotone" dataKey="net" stroke={THIS_MONTH} strokeWidth={2} fill="url(#netFill)" isAnimationActive={false}
                                        activeDot={{ r: 5, fill: THIS_MONTH, stroke: SURFACE, strokeWidth: 2 }} />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>
                    </>
                )}
        </Card>
    );
};

// --- The transactions behind one category's total this month, as Budget to Actual
// lists a sub-category's: a split transaction shows only the part filed here ---
interface SplitLine { subcategory: number | null; subcategory_name?: string | null; amount: string; }
interface Listed extends Omit<Recent, 'splits'> { subcategory?: number | null; subcategory_amount?: string | null; splits?: SplitLine[]; }
// The parts of a transaction that count toward these subcategories: its split
// lines filed there, or the whole amount for an unsplit one
const partsOf = (tx: Listed, ids: number[]): { id: number; name: string; amount: number }[] =>
    tx.splits?.length
        ? tx.splits.filter(line => line.subcategory != null && ids.includes(line.subcategory))
            .map(line => ({ id: line.subcategory!, name: line.subcategory_name || 'Uncategorized', amount: Number(line.amount) }))
        : tx.subcategory != null && ids.includes(tx.subcategory)
            ? [{ id: tx.subcategory, name: tx.subcategory_name || 'Uncategorized', amount: Number(tx.amount) }]
            : [];
const CategoryTransactions = ({ row, income, period, onClose, onOpen }: {
    row: BudgetRow; income: boolean; period: Period; onClose: () => void; onOpen: (tx: Listed) => void;
}) => {
    const [list, setList] = useState<Listed[] | null>(null);
    const [error, setError] = useState('');
    // One subcategory picked from the breakdown, or all of them
    const [only, setOnly] = useState<number | null>(null);
    useEffect(() => {
        // The same months as the figure clicked, as Budget to Actual asks for them
        const when = period.year_to_date
            ? { year: period.year, until_month: asDate(period.end).getMonth() + 1 }
            : { year: period.year, month: period.month };
        api.get('/transactions/', { params: { subcategory: row.subcategory_ids.join(','), ...when } })
            .then(res => setList(res.data.results || res.data))
            .catch(() => setError('The transactions could not be loaded.'));
    }, [row, period]);
    useEffect(() => {
        const close = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', close);
        return () => window.removeEventListener('keydown', close);
    }, [onClose]);
    const ids = only === null ? row.subcategory_ids : [only];
    const part = (tx: Listed) => partsOf(tx, ids).reduce((sum, p) => sum + p.amount, 0);
    const shown = (list || []).filter(tx => partsOf(tx, ids).length > 0);
    const total = shown.reduce((sum, tx) => sum + part(tx), 0);
    const words = wordsFor(period);

    // Each subcategory's part of the total, spending (or income) shown positive
    const sign = income ? 1 : -1;
    const bySub = new Map<number, { name: string; amount: number }>();
    for (const tx of list || []) {
        for (const p of partsOf(tx, row.subcategory_ids)) {
            const entry = bySub.get(p.id) ?? { name: p.name, amount: 0 };
            entry.amount += sign * p.amount;
            bySub.set(p.id, entry);
        }
    }
    const subs = [...bySub.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => b.amount - a.amount);
    const largest = Math.max(...subs.map(sub => sub.amount), 0);

    // Against the period before: by the same day while this one is under way, else the whole of it
    const spent = Number(row.spent);
    const lastByToday = row.last_month_by_today != null ? Number(row.last_month_by_today) : null;
    const lastTotal = row.last_month_total != null ? Number(row.last_month_total) : null;
    const change = lastByToday === null ? 0 : spent - lastByToday;
    // More spending is bad news; more income is good news
    const worse = income ? change < 0 : change > 0;
    return (
        // A sheet from the bottom on a phone, a window in the middle on a computer
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-end md:items-center justify-center md:p-4" onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-label={`${row.category} transactions`} onClick={e => e.stopPropagation()}
                className="bg-gray-900 border border-gray-800 w-full max-w-2xl rounded-t-2xl md:rounded-2xl shadow-2xl flex flex-col max-h-[85dvh] pb-[env(safe-area-inset-bottom)]">
                <div className="flex justify-between items-start gap-3 p-5 border-b border-gray-800">
                    <div>
                        <h2 className="text-lg font-bold text-white">{row.category}</h2>
                        <p className="text-xs text-gray-400 mt-1">{words.name} · {income ? 'received' : 'spent'} {money(spent, true)}</p>
                        {lastByToday !== null && (
                            <p className="text-xs text-gray-400 mt-1">
                                {money(lastByToday)} {period.is_current ? `by ${shortDate(words.sameDay)} ${words.unitWord}` : `in ${words.previousWhole}`}
                                {Math.abs(change) >= 0.5 && (
                                    <span className={`ml-1.5 font-bold ${worse ? 'text-red-400' : 'text-green-400'}`}>
                                        {change > 0 ? '▲' : '▼'} {money(Math.abs(change))} {change > 0 ? 'more' : 'less'}
                                    </span>
                                )}
                                {lastTotal !== null && period.is_current && <span className="text-gray-500"> · {money(lastTotal)} in all of {words.previousWhole}</span>}
                            </p>
                        )}
                    </div>
                    <button onClick={onClose} aria-label="Close" className="text-gray-500 hover:text-white p-1"><XMarkIcon className="w-6 h-6" /></button>
                </div>
                <div className="overflow-y-auto flex-1">
                    {/* What the total is made of: each subcategory, largest first; one picked narrows the list */}
                    {subs.length > 1 && (
                        <div className="px-5 py-3 border-b border-gray-800 space-y-1">
                            {subs.map(sub => (
                                <button key={sub.id} type="button" onClick={() => setOnly(only === sub.id ? null : sub.id)} aria-pressed={only === sub.id}
                                    className={`w-full text-left rounded-md px-2 py-1.5 -mx-2 ${only === sub.id ? 'bg-blue-900/30' : 'hover:bg-gray-800/60'}`}>
                                    <div className="flex justify-between gap-3 text-sm">
                                        <span className={`truncate ${only === null || only === sub.id ? 'text-white' : 'text-gray-500'}`}>{sub.name}</span>
                                        <span className="font-mono text-gray-300 shrink-0">{money(sub.amount)}</span>
                                    </div>
                                    <div className="h-1.5 bg-gray-800 rounded-full mt-1 overflow-hidden">
                                        <div className={`h-full rounded-full ${only === null || only === sub.id ? 'bg-blue-500' : 'bg-gray-600'}`}
                                            style={{ width: `${largest > 0 ? Math.max(0, sub.amount / largest) * 100 : 0}%` }} />
                                    </div>
                                </button>
                            ))}
                            {only !== null && (
                                <button type="button" onClick={() => setOnly(null)} className="text-xs font-bold text-blue-400 hover:text-blue-300 pt-1">
                                    Show all of {row.category}
                                </button>
                            )}
                        </div>
                    )}
                    {error ? <p className="p-6 text-red-400" role="alert">{error}</p>
                        : !list ? <p className="p-6 text-gray-500">Loading...</p>
                        : !shown.length ? <p className="p-6 text-gray-500">No transactions in {row.category} in {words.name}.</p> : (
                        <ul className="divide-y divide-gray-800">
                            {shown.map(tx => {
                                const whole = Number(tx.amount), share = part(tx);
                                return (
                                    <li key={tx.id}>
                                        <button type="button" onClick={() => onOpen(tx)} title="Open this transaction"
                                            className="w-full text-left flex items-center justify-between gap-3 px-5 py-3 hover:bg-gray-800/60">
                                            <div className="min-w-0">
                                                <p className="text-sm text-white truncate">{tx.description}</p>
                                                <p className="text-xs text-gray-500 truncate">
                                                    {shortDate(tx.date)} · {tx.subcategory_name || (tx.splits?.length ? 'Split' : '')}{tx.account_name ? ` · ${tx.account_name}` : ''}
                                                </p>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <p className={`text-sm font-mono ${share < 0 ? 'text-white' : 'text-green-400'}`}>{money(share, true)}</p>
                                                {Math.abs(share - whole) > 0.005 && <p className="text-xs text-gray-500 font-mono">split, of {money(whole, true)}</p>}
                                            </div>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
                {shown.length > 0 && (
                    <div className="flex justify-between items-center px-5 py-3 border-t border-gray-800 text-sm">
                        <span className="text-xs uppercase tracking-wide text-gray-500 font-bold">
                            {only === null ? 'Total' : bySub.get(only)?.name} · {shown.length} transaction{shown.length === 1 ? '' : 's'}
                        </span>
                        <span className="font-mono font-bold text-white">{money(total, true)}</span>
                    </div>
                )}
            </div>
        </div>
    );
};

// --- Which period the Dashboard shows: a month, or a year to date ---
// Kept in the address (?month=2026-11 or ?ytd=2026), so Back and a reload keep it
type Chosen = { ytd: false; year: number; month: number } | { ytd: true; year: number; month?: undefined };
const readChosen = (params: URLSearchParams, now: Date): Chosen => {
    const ytd = Number(params.get('ytd'));
    if (ytd >= 1900 && ytd <= now.getFullYear()) return { ytd: true, year: ytd };
    const match = /^(\d{4})-(\d{1,2})$/.exec(params.get('month') || '');
    if (match) {
        const year = Number(match[1]), month = Number(match[2]);
        if (month >= 1 && month <= 12 && (year < now.getFullYear() || (year === now.getFullYear() && month <= now.getMonth() + 1))) {
            return { ytd: false, year, month };
        }
    }
    return { ytd: false, year: now.getFullYear(), month: now.getMonth() + 1 };
};

const Dashboard = () => {
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const now = useMemo(() => new Date(), []);
    const chosen = readChosen(params, now);
    const choose = (next: Chosen) => {
        const isNow = !next.ytd && next.year === now.getFullYear() && next.month === now.getMonth() + 1;
        setParams(isNow ? {} : next.ytd ? { ytd: String(next.year) } : { month: `${next.year}-${next.month}` });
    };
    const [data, setData] = useState<Overview | null>(null);
    const [error, setError] = useState('');
    // The Budget card shows expenses or income
    const [budgetKind, setBudgetKind] = useState<'EXP' | 'INC'>('EXP');
    // The budget row whose transactions are open
    const [opened, setOpened] = useState<BudgetRow | null>(null);
    const load = () => {
        setError('');
        api.get('/dashboard/', { params: { year: chosen.year, month: chosen.ytd ? 'ytd' : chosen.month } })
            .then(res => setData(res.data)).catch(() => setError('The dashboard could not be loaded.'));
    };
    useEffect(() => { setOpened(null); load(); }, [chosen.ytd, chosen.year, chosen.month]);

    // Opens the transaction in the register's edit window (TransactionList)
    const openTransaction = (tx: Recent) => {
        sessionStorage.setItem('pendingEditTx', JSON.stringify(tx));
        navigate('/transactions');
    };

    const words = data ? wordsFor(data.period) : null;
    const monthName = words?.name ?? '';
    const month = data?.month;
    const net = Number(month?.net ?? 0);

    return (
        <div className="max-w-7xl mx-auto space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-white">Dashboard</h1>
                    {monthName && <p className="text-sm text-gray-400">{monthName}{data!.period.is_current && !data!.period.year_to_date ? ' so far' : ''}</p>}
                </div>
                <div className="flex items-center gap-2">
                    <PeriodPicker value={{ year: chosen.year, month: chosen.ytd ? null : chosen.month }}
                        onChange={next => choose(next.month === null ? { ytd: true, year: next.year } : { ytd: false, year: next.year, month: next.month })}
                        latest={{ year: now.getFullYear(), month: now.getMonth() + 1 }} />
                    <button onClick={load} className="text-gray-500 hover:text-white p-2" aria-label="Refresh" title="Refresh">
                        <ArrowPathIcon className="w-5 h-5" />
                    </button>
                </div>
            </div>
            {error && <p className="text-red-400" role="alert">{error}</p>}
            {!data ? (!error && <p className="text-gray-500">Loading...</p>) : (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                        <Tile label="Income" value={money(Number(month!.income))}
                            note={Number(month!.income_budget) > 0 ? `of ${money(Number(month!.income_budget))} budgeted` : undefined} />
                        <Tile label="Expenses" value={money(Number(month!.expenses))}
                            note={Number(month!.expense_budget) > 0 ? `of ${money(Number(month!.expense_budget))} budgeted` : undefined} />
                        <Tile label="Net" value={`${net < 0 ? '−' : '+'}${money(Math.abs(net))}`} tone={net < 0 ? 'bad' : 'good'}
                            note={net < 0 ? 'Spent more than earned' : 'Left over'} />
                        <Tile label="Savings rate" value={month!.savings_rate === null ? '—' : `${month!.savings_rate}%`}
                            note={month!.savings_rate === null ? (data.period.is_current ? 'No income yet' : 'No income') : 'Of income kept'} />
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                        <div className="space-y-6">
                            <Card title="Budget" aside={monthName} action={
                                <div className="flex items-center gap-3">
                                    <select value={budgetKind} onChange={e => setBudgetKind(e.target.value as 'EXP' | 'INC')} aria-label="Show expenses or income"
                                        className="bg-gray-800 border border-gray-700 rounded-lg text-white text-sm py-1 pl-2 pr-8">
                                        <option value="EXP">Expenses</option>
                                        <option value="INC">Income</option>
                                    </select>
                                    <SeeAll to="/budget">Budget to Actual</SeeAll>
                                </div>
                            }>
                                <BudgetBars key={budgetKind} rows={data.budget[budgetKind] || []} income={budgetKind === 'INC'} onOpen={setOpened} />
                            </Card>
                            <NetWorthCard />
                        </div>
                        <div className="space-y-6">
                            <Card title="Spending" aside={`${money(Number(data.spending.spent))}${data.period.is_current ? ' so far' : ''}`}>
                                <SpendingChart spending={data.spending} period={data.period} />
                            </Card>
                            <Card title="Recent transactions" action={<SeeAll to="/transactions">All transactions</SeeAll>}>
                                {!data.recent.length ? <p className="text-sm text-gray-500">No transactions yet.</p> : (
                                    <ul className="-my-2 divide-y divide-gray-800">
                                        {data.recent.map(tx => {
                                            const amount = Number(tx.amount);
                                            const category = tx.linked_transaction ? 'Transfer'
                                                : (tx.splits?.length ?? 0) > 0 ? `Split (${tx.splits!.length})`
                                                : tx.subcategory_name || 'Uncategorized';
                                            return (
                                                <li key={tx.id}>
                                                    <button onClick={() => openTransaction(tx)} className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-gray-800/40 rounded-lg px-1">
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-white truncate">{tx.description}</p>
                                                            <p className="text-xs text-gray-500 truncate">
                                                                {shortDate(tx.date)} · <span className={category === 'Uncategorized' ? 'text-amber-300' : ''}>{category}</span> · {tx.account_name}
                                                            </p>
                                                        </div>
                                                        <span className={`font-mono shrink-0 ${amount < 0 ? 'text-gray-200' : 'text-green-400'}`}>{money(amount, true)}</span>
                                                        <ChevronRightIcon className="w-4 h-4 text-gray-600 shrink-0" />
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </Card>
                            <Card title="Coming up" aside="next 30 days" action={<SeeAll to="/settings?tab=recurring">Recurring</SeeAll>}>
                                {!data.upcoming.length ? <p className="text-sm text-gray-500">No recurring transactions due in the next 30 days.</p> : (
                                    <ul className="-my-2 divide-y divide-gray-800">
                                        {data.upcoming.map(item => {
                                            const amount = Number(item.amount);
                                            return (
                                                <li key={`${item.id}-${item.date}`} className="flex items-center gap-3 py-2.5 px-1">
                                                    <div className="w-12 shrink-0 text-center">
                                                        <p className="text-[10px] uppercase text-gray-500">{asDate(item.date).toLocaleDateString('en-US', { month: 'short' })}</p>
                                                        <p className="text-lg font-bold text-white leading-none">{asDate(item.date).getDate()}</p>
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-white truncate">{item.name}</p>
                                                        <p className="text-xs text-gray-500 truncate">{item.subcategory_name || 'Uncategorized'} · {item.account_name}</p>
                                                    </div>
                                                    <span className={`font-mono shrink-0 ${amount < 0 ? 'text-gray-200' : 'text-green-400'}`}>{money(amount, true)}</span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </Card>
                        </div>
                    </div>
                </>
            )}
            {opened && data && (
                <CategoryTransactions row={opened} income={budgetKind === 'INC'} period={data.period}
                    onClose={() => setOpened(null)} onOpen={openTransaction} />
            )}
        </div>
    );
};

export default Dashboard;
