// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ResponsiveContainer, Sankey, Tooltip } from 'recharts';
import { Bars3BottomLeftIcon, ChevronDownIcon, ChevronRightIcon, TableCellsIcon } from '@heroicons/react/24/outline';
import api from '../api';

// Reports (finance/reports.py, /api/reports/): income and spending over any
// dates, counted as Budget to Actual counts them. Three views: where the
// money went (Income Statement: spending counted when it happens, whatever
// paid for it, so credit card payments aren't counted again; not a cash
// flow), and spending and income by category and month.

// Colours, checked for colour-blind separation and contrast on the dark
// background. Money in is blue; what's kept (Savings, Added to cash) is
// green-aqua, so green means a good outcome
const MONEY_IN = '#3987e5';
const KEPT = '#199e70';
// A shortfall (spent more than came in) is a strong red, striped so it
// can't be taken for a category's softer red
const SHORTFALL = '#ef4444';
const STRIPES = `repeating-linear-gradient(135deg, ${SHORTFALL} 0 2px, transparent 2px 5px)`;
// Each expense category its own colour, largest first, in an order checked so
// neighbours (starting beside Savings) stay distinguishable; every block is
// also labelled. Past six, the rest share a gray "Other"
const EXPENSE_COLOURS = ['#d95926', '#9085e9', '#c98500', '#d55181', '#0ca30c', '#e66767'];
const OTHER = '#6b7280';
const expenseColours = (rows: Row[]) => {
    const colours = new Map<string, string>();
    rows.filter(row => Number(row.amount) > 0)
        .forEach((row, index) => colours.set(row.category, EXPENSE_COLOURS[index] ?? OTHER));
    return colours;
};

interface Sub { name: string; amount: string; }
interface Row { category: string; amount: string; share: string | null; subcategories: Sub[]; }
interface MonthRow { month: string; income: string; expenses: string; }
interface Report {
    start: string; end: string;
    totals: { income: string; expenses: string; net: string; savings_rate: string | null };
    income: Row[]; expenses: Row[]; months: MonthRow[];
}

const money = (value: number, cents = false) => value.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0,
});
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const asDate = (value: string) => new Date(value + 'T00:00:00');
const longDate = (value: string) => asDate(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

type PeriodKey = 'this_month' | 'last_month' | 'last_3' | 'this_year' | 'last_year' | 'last_12' | 'custom';
const PERIODS: [PeriodKey, string][] = [
    ['this_month', 'This month'], ['last_month', 'Last month'], ['last_3', 'Last 3 months'],
    ['this_year', 'This year'], ['last_year', 'Last year'], ['last_12', 'Last 12 months'], ['custom', 'Custom dates'],
];
// The dates a period covers; whole months, ending today for the current ones
const periodDates = (key: PeriodKey): { start: string; end: string } => {
    const today = new Date();
    const y = today.getFullYear(), m = today.getMonth();
    const first = (year: number, month: number) => new Date(year, month, 1);
    const last = (year: number, month: number) => new Date(year, month + 1, 0);
    switch (key) {
        case 'last_month': return { start: iso(first(y, m - 1)), end: iso(last(y, m - 1)) };
        case 'last_3': return { start: iso(first(y, m - 2)), end: iso(today) };
        case 'this_year': return { start: iso(first(y, 0)), end: iso(today) };
        case 'last_year': return { start: iso(first(y - 1, 0)), end: iso(last(y - 1, 11)) };
        case 'last_12': return { start: iso(first(y, m - 11)), end: iso(today) };
        default: return { start: iso(first(y, m)), end: iso(today) };
    }
};

type Tab = 'statement' | 'cashflow';
const TABS: [Tab, string][] = [['statement', 'Income Statement'], ['cashflow', 'Cash Flow Statement']];

const Tile = ({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'good' | 'bad' }) => (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 flex flex-col items-center justify-center text-center">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{label}</p>
        <p className={`text-2xl font-bold font-mono mt-1 ${tone === 'good' ? 'text-green-400' : tone === 'bad' ? 'text-red-400' : 'text-white'}`}>{value}</p>
        {note && <p className="text-xs text-gray-500 mt-1">{note}</p>}
    </div>
);

// --- Income Statement: income → total → each expense category, and savings ---
interface FlowNode { name: string; kind: 'income_sub' | 'income' | 'hub' | 'expense' | 'sub' | 'savings' | 'shortfall'; amount: number; colour?: string; parent?: boolean; }
const colourOf = (node: FlowNode | undefined) => node?.colour
    ?? (node?.kind === 'shortfall' ? SHORTFALL : node?.kind === 'savings' ? KEPT : MONEY_IN);

// The names a flow diagram uses: the Income Statement's, or cash flow's
interface FlowLabels { total: string; surplus: string; shortfall: string; shortfallNote: string; inflow: string; describe: string; inTitle: string; outTitle: string; }
const STATEMENT_LABELS: FlowLabels = {
    total: 'Total income', surplus: 'Savings', shortfall: 'Shortfall', shortfallNote: 'Shortfall: spent more than came in',
    inflow: 'Income', describe: 'Income statement', inTitle: 'Income', outTitle: 'Expenses',
};
const CASH_LABELS: FlowLabels = {
    total: 'Cash in', surplus: 'Added to cash', shortfall: 'From cash on hand', shortfallNote: 'From cash on hand: more went out than came in',
    inflow: 'Cash in', describe: 'Cash flow', inTitle: 'Cash in', outTitle: 'Cash out',
};

const IncomeStatement = ({ report }: { report: Report }) => (
    <StatementViews inflows={report.income} outflows={report.expenses} labels={STATEMENT_LABELS} />
);

// What each view lists: categories and their sub-categories, or either alone
type Show = 'both' | 'category' | 'sub';
type View = 'flow' | 'bars' | 'report';

// A small flow-diagram icon: two columns joined by curved streams
const FlowIcon = ({ className }: { className?: string }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className={className} aria-hidden="true">
        <path d="M4 5v14M20 4v5M20 13v7" strokeLinecap="round" />
        <path d="M4 8c8 0 8-3 16-3M4 15c8 0 8 2 16 2" />
    </svg>
);
const VIEWS: [View, string, (props: { className?: string }) => JSX.Element][] = [
    ['flow', 'Flow diagram', FlowIcon],
    ['bars', 'Bar graph', props => <Bars3BottomLeftIcon {...props} />],
    ['report', 'Report', props => <TableCellsIcon {...props} />],
];

// The Income Statement and the Cash Flow Statement: one set of figures, three ways to see them
const StatementViews = ({ inflows, outflows, labels }: { inflows: Row[]; outflows: Row[]; labels: FlowLabels }) => {
    const [show, setShow] = useState<Show>('both');
    // A phone opens on the table: the flow diagram is wider than the screen
    // (it's still one tap away, and scrolls sideways there)
    const [view, setView] = useState<View>(() =>
        typeof window !== 'undefined' && window.matchMedia?.('(max-width: 639px)').matches ? 'report' : 'flow');
    return (
        <div>
            <div className="flex justify-end items-center gap-2 mb-3">
                <select value={show} onChange={e => setShow(e.target.value as Show)} aria-label="Show"
                    className="bg-gray-800 border border-gray-700 rounded-lg text-white text-sm py-1 pl-2 pr-2">
                    <option value="both">Category &amp; Sub-Category</option>
                    <option value="category">Category only</option>
                    <option value="sub">Sub-Category only</option>
                </select>
                <div className="flex bg-gray-950 rounded-lg p-0.5 border border-gray-800" role="group" aria-label="View">
                    {VIEWS.map(([key, label, Icon]) => (
                        <button key={key} onClick={() => setView(key)} aria-pressed={view === key} aria-label={label} title={label}
                            className={`p-1.5 rounded-md ${view === key ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300'}`}>
                            <Icon className="w-4 h-4" />
                        </button>
                    ))}
                </div>
            </div>
            {view === 'flow' && <FlowDiagram inflows={inflows} outflows={outflows} labels={labels} show={show} />}
            {view === 'bars' && <BarsView inflows={inflows} outflows={outflows} labels={labels} show={show} />}
            {view === 'report' && <ReportView inflows={inflows} outflows={outflows} labels={labels} show={show} />}
        </div>
    );
};

// The lines a view lists for one side: categories, each with its sub-categories, or the sub-categories alone
interface Item { key: string; name: string; note?: string; amount: number; colour: string; subs: { name: string; amount: number }[]; }
const itemsOf = (rows: Row[], show: Show, colourFor: (category: string) => string): Item[] => {
    const positive = rows.filter(row => Number(row.amount) > 0);
    if (show === 'sub') {
        return positive.flatMap(row => row.subcategories.filter(sub => Number(sub.amount) > 0).map(sub => ({
            key: `${row.category}:${sub.name}`, name: sub.name, note: row.category, amount: Number(sub.amount), colour: colourFor(row.category), subs: [],
        }))).sort((a, b) => b.amount - a.amount);
    }
    return positive.map(row => ({
        key: row.category, name: row.category, amount: Number(row.amount), colour: colourFor(row.category),
        subs: show === 'both' ? row.subcategories.filter(sub => Number(sub.amount) > 0).map(sub => ({ name: sub.name, amount: Number(sub.amount) })) : [],
    }));
};
const sumOf = (rows: Row[]) => rows.reduce((total, row) => total + Math.max(Number(row.amount), 0), 0);

// --- Bars: money in and money out, each category a horizontal bar on one scale ---
const BarsView = ({ inflows, outflows, labels, show }: { inflows: Row[]; outflows: Row[]; labels: FlowLabels; show: Show }) => {
    const [open, setOpen] = useState<Set<string>>(new Set());
    const colours = useMemo(() => expenseColours(outflows), [outflows]);
    const sides: [string, Item[], number][] = [
        [labels.inTitle, itemsOf(inflows, show, () => MONEY_IN), sumOf(inflows)],
        [labels.outTitle, itemsOf(outflows, show, category => colours.get(category) ?? OTHER), sumOf(outflows)],
    ];
    // One scale for both sides, so money in and out compare at a glance
    const largest = Math.max(...sides.flatMap(([, items]) => items.map(item => item.amount)), 1);
    const net = sumOf(inflows) - sumOf(outflows);
    const toggle = (key: string) => setOpen(prev => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
    if (!sides.some(([, items]) => items.length)) return <p className="text-sm text-gray-500 py-12 text-center">Nothing came in or went out in these dates.</p>;
    return (
        <div className="space-y-6">
            {sides.map(([title, items, total]) => (
                <div key={title}>
                    <div className="flex justify-between text-xs uppercase font-bold text-gray-500 px-1 mb-1">
                        <span>{title}</span><span className="font-mono">{money(total)}</span>
                    </div>
                    {!items.length ? <p className="text-sm text-gray-500 px-1 py-2">None</p> : (
                        <ul className="divide-y divide-gray-800">
                            {items.map(item => {
                                const expandable = item.subs.length > 0;
                                const expanded = open.has(item.key);
                                const body = (
                                    <>
                                        <div className="flex items-center gap-2">
                                            {expandable && (expanded ? <ChevronDownIcon className="w-4 h-4 text-gray-500 shrink-0" /> : <ChevronRightIcon className="w-4 h-4 text-gray-500 shrink-0" />)}
                                            <span className="text-white flex-1 min-w-0 truncate">
                                                {item.name}{item.note && <span className="text-xs text-gray-500 ml-2">{item.note}</span>}
                                            </span>
                                            <span className="font-mono text-gray-200">{money(item.amount)}</span>
                                            <span className="font-mono text-xs text-gray-500 w-12 text-right">{total > 0 ? `${(item.amount / total * 100).toFixed(1)}%` : ''}</span>
                                        </div>
                                        <div className={`h-2 bg-gray-800 rounded-full mt-2 overflow-hidden ${expandable ? 'ml-6' : ''}`}>
                                            <div className="h-full rounded-full" style={{ width: `${item.amount / largest * 100}%`, background: item.colour }} />
                                        </div>
                                    </>
                                );
                                return (
                                    <Fragment key={item.key}>
                                        <li>
                                            {expandable
                                                ? <button onClick={() => toggle(item.key)} aria-expanded={expanded} className="w-full text-left py-3 px-1 hover:bg-gray-800/40 rounded-lg">{body}</button>
                                                : <div className="py-3 px-1">{body}</div>}
                                        </li>
                                        {expanded && item.subs.map(sub => (
                                            <li key={sub.name} className="py-2 pl-7 pr-1 text-sm">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-gray-300 flex-1 min-w-0 truncate">{sub.name}</span>
                                                    <span className="font-mono text-gray-300">{money(sub.amount)}</span>
                                                    <span className="font-mono text-xs text-gray-500 w-12 text-right">{total > 0 ? `${(sub.amount / total * 100).toFixed(1)}%` : ''}</span>
                                                </div>
                                                <div className="h-1.5 bg-gray-800 rounded-full mt-1.5 overflow-hidden">
                                                    <div className="h-full rounded-full opacity-70" style={{ width: `${sub.amount / largest * 100}%`, background: item.colour }} />
                                                </div>
                                            </li>
                                        ))}
                                    </Fragment>
                                );
                            })}
                        </ul>
                    )}
                </div>
            ))}
            <div className="flex justify-between items-center border-t border-gray-700 pt-3 px-1">
                <span className="font-bold text-white">{net < 0 ? labels.shortfall : labels.surplus}</span>
                <span className={`font-mono font-bold ${net < 0 ? 'text-red-400' : 'text-green-400'}`}>{net < 0 ? '−' : ''}{money(Math.abs(net))}</span>
            </div>
        </div>
    );
};

// --- Report: the figures as a table, with totals ---
const ReportView = ({ inflows, outflows, labels, show }: { inflows: Row[]; outflows: Row[]; labels: FlowLabels; show: Show }) => {
    const sides: [string, Item[], number][] = [
        [labels.inTitle, itemsOf(inflows, show, () => ''), sumOf(inflows)],
        [labels.outTitle, itemsOf(outflows, show, () => ''), sumOf(outflows)],
    ];
    const net = sumOf(inflows) - sumOf(outflows);
    const cents = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    const percent = (value: number, total: number) => total > 0 ? `${(value / total * 100).toFixed(1)}%` : '';
    // Fits a phone: smaller indents and a narrow Share column, names wrap
    const cell = 'py-1.5 pl-2 text-right font-mono tabular-nums whitespace-nowrap';
    return (
        <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-gray-200">
                <thead className="text-xs uppercase text-gray-500">
                    <tr><th className="text-left font-bold py-1.5">{show === 'sub' ? 'Sub-category' : 'Category'}</th><th className="text-right font-bold">Amount</th><th className="text-right font-bold w-12 sm:w-20">Share</th></tr>
                </thead>
                <tbody>
                    {sides.map(([title, items, total]) => (
                        <Fragment key={title}>
                            <tr><td colSpan={3} className="pt-4 pb-1 font-bold text-white">{title}</td></tr>
                            {!items.length && <tr><td colSpan={3} className="py-1.5 pl-2 sm:pl-4 text-gray-500">None</td></tr>}
                            {items.map(item => (
                                <Fragment key={item.key}>
                                    <tr className="border-t border-gray-800">
                                        <td className={`py-1.5 pl-2 sm:pl-4 ${item.subs.length ? 'font-bold text-white' : ''}`}>
                                            {item.name}{item.note && <span className="block sm:inline text-xs text-gray-500 sm:ml-2">{item.note}</span>}
                                        </td>
                                        <td className={`${cell} ${item.subs.length ? 'font-bold text-white' : ''}`}>{cents(item.amount)}</td>
                                        <td className={`${cell} text-gray-500 text-xs`}>{percent(item.amount, total)}</td>
                                    </tr>
                                    {item.subs.map(sub => (
                                        <tr key={sub.name} className="text-gray-400">
                                            <td className="py-1 pl-5 sm:pl-10">{sub.name}</td>
                                            <td className={`${cell} py-1`}>{cents(sub.amount)}</td>
                                            <td className={`${cell} py-1 text-xs`}>{percent(sub.amount, total)}</td>
                                        </tr>
                                    ))}
                                </Fragment>
                            ))}
                            <tr className="border-t border-gray-600">
                                <td className="py-2 font-bold text-white">Total {title.toLowerCase()}</td>
                                <td className={`${cell} py-2 font-bold text-white`}>{cents(total)}</td>
                                <td />
                            </tr>
                        </Fragment>
                    ))}
                    <tr className="border-t-2 border-gray-500">
                        <td className="py-2.5 font-bold text-white">{net < 0 ? labels.shortfall : labels.surplus}</td>
                        <td className={`${cell} py-2.5 font-bold ${net < 0 ? 'text-red-400' : 'text-green-400'}`}>{net < 0 ? `(${cents(-net)})` : cents(net)}</td>
                        <td className={`${cell} py-2.5 text-xs text-gray-500`}>{percent(Math.abs(net), sumOf(inflows))}</td>
                    </tr>
                </tbody>
            </table>
        </div>
    );
};

// Money in on the left, by category and sub-category, through a total, out on the right
const FlowDiagram = ({ inflows, outflows, labels, show }: { inflows: Row[]; outflows: Row[]; labels: FlowLabels; show: Show }) => {
    const { nodes, links } = useMemo(() => {
        const cats = show !== 'sub', subs = show !== 'category';
        const nodes: FlowNode[] = [];
        const links: { source: number; target: number; value: number }[] = [];
        const add = (node: FlowNode) => { nodes.push(node); return nodes.length - 1; };
        const subsOf = (rows: Row[], category: string) => (rows.find(r => r.category === category)?.subcategories || [])
            .map(sub => ({ name: sub.name, amount: Number(sub.amount) })).filter(sub => sub.amount > 0);
        const income = inflows.map(row => ({ name: row.category, amount: Number(row.amount) })).filter(row => row.amount > 0);
        const expenses = outflows.map(row => ({ name: row.category, amount: Number(row.amount) })).filter(row => row.amount > 0);
        const incomeTotal = income.reduce((sum, row) => sum + row.amount, 0);
        const expenseTotal = expenses.reduce((sum, row) => sum + row.amount, 0);

        // Income: sub-category → category → total, or either straight into the total
        const intoTotal: number[] = [];
        if (cats && subs) {
            const subNodes = income.map(row => subsOf(inflows, row.name).map(sub => add({ ...sub, kind: 'income_sub' })));
            income.forEach((row, index) => {
                const category = add({ ...row, kind: 'income' });
                subNodes[index].forEach(from => links.push({ source: from, target: category, value: nodes[from].amount }));
                intoTotal.push(category);
            });
        } else if (cats) {
            income.forEach(row => intoTotal.push(add({ ...row, kind: 'income' })));
        } else {
            income.forEach(row => subsOf(inflows, row.name).forEach(sub => intoTotal.push(add({ ...sub, kind: 'income_sub' }))));
        }
        // Spent more than came in: the difference came from savings
        if (expenseTotal > incomeTotal) intoTotal.push(add({ name: labels.shortfall, amount: expenseTotal - incomeTotal, kind: 'shortfall' }));
        // Not just "Income", which is often an income category's own name too
        const hub = add({ name: expenseTotal > incomeTotal ? 'Total' : labels.total, amount: Math.max(incomeTotal, expenseTotal), kind: 'hub' });
        intoTotal.forEach(from => links.push({ source: from, target: hub, value: nodes[from].amount }));
        if (incomeTotal > expenseTotal) {
            links.push({ source: hub, target: add({ name: labels.surplus, amount: incomeTotal - expenseTotal, kind: 'savings' }), value: incomeTotal - expenseTotal });
        }

        // Expenses: the six largest categories each in their own colour; any others together as "Other"
        const colours = expenseColours(outflows);
        const shown = expenses.length > EXPENSE_COLOURS.length ? expenses.slice(0, EXPENSE_COLOURS.length) : expenses;
        const rest = expenses.slice(shown.length);
        if (!cats) {
            // Sub-categories straight from the total, each in its category's colour
            expenses.forEach(row => subsOf(outflows, row.name).forEach(sub =>
                links.push({ source: hub, target: add({ ...sub, kind: 'sub', colour: colours.get(row.name) ?? OTHER }), value: sub.amount })));
            return { nodes, links };
        }
        const columns = [...shown.map(row => ({ ...row, colour: colours.get(row.name) })),
            ...(rest.length ? [{ name: `Other (${rest.length})`, amount: rest.reduce((sum, row) => sum + row.amount, 0), colour: OTHER }] : [])];
        const children = new Map<string, { name: string; amount: number }[]>();
        if (subs) {
            shown.forEach(row => children.set(row.name, subsOf(outflows, row.name)));
            // "Other" opens into the categories it holds
            if (rest.length) children.set(columns[columns.length - 1].name, rest);
        }
        const categoryNodes = columns.map(row => {
            const node = add({ ...row, kind: 'expense', parent: (children.get(row.name)?.length ?? 0) > 0 });
            links.push({ source: hub, target: node, value: row.amount });
            return node;
        });
        // Then each category's sub-categories, in its colour
        columns.forEach((row, index) => (children.get(row.name) || []).forEach(sub =>
            links.push({ source: categoryNodes[index], target: add({ ...sub, kind: 'sub', colour: row.colour }), value: sub.amount })));
        return { nodes, links };
    }, [inflows, outflows, labels, show]);

    const sum = (rows: Row[]) => rows.reduce((total, row) => total + Math.max(Number(row.amount), 0), 0);
    const base = Math.max(sum(inflows), sum(outflows)) || 1;
    if (!links.length) return <p className="text-sm text-gray-500 py-12 text-center">Nothing came in or went out in these dates.</p>;
    // Tall enough for the busiest column to keep its labels apart
    const column = (kinds: FlowNode['kind'][]) => nodes.filter(node => kinds.includes(node.kind)).length;
    // Each block needs about 34px for its two-line label, plus the gap below it
    const busiest = Math.max(column(['income_sub', 'shortfall']), column(['income']), column(['expense', 'savings']), column(['sub']));
    const height = Math.max(380, busiest * 56 + 60);

    const Node = (props: any) => {
        const node = nodes[props.index];
        if (!node) return <g />;
        const share = node.amount / base * 100;
        const right = node.kind === 'expense' || node.kind === 'sub' || node.kind === 'savings';
        // A category that opens into sub-categories is labelled on its left, clear of its streams
        const x = node.parent ? props.x - 8 : props.x + props.width + 8;
        const anchor = node.parent ? 'end' : 'start';
        return (
            <g>
                {node.kind === 'shortfall' ? (<>
                    <defs>
                        <pattern id="shortfall-stripes" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                            <rect width="2" height="5" fill={SHORTFALL} />
                        </pattern>
                    </defs>
                    <rect x={props.x} y={props.y} width={props.width} height={Math.max(props.height, 1)} fill="url(#shortfall-stripes)" stroke={SHORTFALL} strokeWidth={1} rx={2} />
                </>) : (
                    <rect x={props.x} y={props.y} width={props.width} height={Math.max(props.height, 1)} fill={colourOf(node)} rx={2} />
                )}
                <text x={x} textAnchor={anchor} y={props.y + props.height / 2 - 2} fill="#e5e7eb" fontSize={12} dominantBaseline="auto">
                    {node.name}
                </text>
                <text x={x} textAnchor={anchor} y={props.y + props.height / 2 + 12} fill="#9ca3af" fontSize={11} fontFamily="ui-monospace, monospace">
                    {money(node.amount)}{right || node.kind === 'income' || node.kind === 'income_sub' ? ` (${share.toFixed(1)}%)` : ''}
                </text>
            </g>
        );
    };
    const Link = (props: any) => {
        // Coloured by where it goes, or for the streams into Income, where it comes from
        const link = links[props.index];
        const target = link && nodes[link.target], source = link && nodes[link.source];
        const colour = colourOf(target?.kind === 'hub' ? source : target);
        const { sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth } = props;
        // A filled band, not one thick stroke: a stroke's edge stays square to
        // the curve, so a wide, steep stream bulged past the bar it runs into
        const half = Math.max(linkWidth, 1) / 2;
        const edge = (dy: number) => `${sourceControlX},${sourceY + dy} ${targetControlX},${targetY + dy} ${targetX},${targetY + dy}`;
        const back = (dy: number) => `${targetControlX},${targetY + dy} ${sourceControlX},${sourceY + dy} ${sourceX},${sourceY + dy}`;
        return (
            <path d={`M${sourceX},${sourceY - half} C${edge(-half)} L${targetX},${targetY + half} C${back(half)} Z`}
                fill={colour} fillOpacity={0.25} stroke="none" />
        );
    };
    const FlowTooltip = ({ active, payload }: any) => {
        if (!active || !payload?.length) return null;
        const item = payload[0];
        return (
            <div className="bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs shadow-xl">
                <p className="text-gray-200">{item.name}</p>
                <p className="text-white font-bold font-mono">{money(Number(item.value), true)}</p>
            </div>
        );
    };

    return (
        <div className="overflow-x-auto">
            <div className={show === 'both' ? 'min-w-[1000px]' : 'min-w-[640px]'} style={{ height }} role="img"
                aria-label={`${labels.describe}: ${money(sum(inflows))} in, ${money(sum(outflows))} out.`}>
                <ResponsiveContainer width="100%" height="100%">
                    <Sankey data={{ nodes: nodes.map(node => ({ name: node.name })), links }}
                        // A gap wide enough for a two-line label, and blocks moved beside the ones they connect to
                        nodeWidth={10} nodePadding={36} iterations={32} sort={false} align="left"
                        margin={{ top: 12, right: 190, bottom: 36, left: 10 }}
                        node={Node} link={Link}>
                        <Tooltip content={<FlowTooltip />} />
                    </Sankey>
                </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-4 mt-3 text-xs text-gray-400">
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: MONEY_IN }} />{labels.inflow}</span>
                {nodes.some(node => node.kind === 'savings') && (
                    <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: KEPT }} />{labels.surplus}</span>
                )}
                {nodes.filter(node => node.kind === 'expense').map(node => (
                    <span key={node.name} className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: node.colour }} />{node.name}</span>
                ))}
                {nodes.some(node => node.kind === 'shortfall') && (
                    <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border" style={{ background: STRIPES, borderColor: SHORTFALL }} />{labels.shortfallNote}</span>
                )}
            </div>
        </div>
    );
};

// --- Cash Flow Statement (finance/cashflow.py): cash in and out of the
// checking, savings and cash accounts, as a flow diagram ---
interface CashStatement {
    start: string; end: string; beginning_cash: string; ending_cash: string; unexplained: string;
    totals: { inflows: string; outflows: string; net_change: string };
    inflows: Row[]; outflows: Row[];
}

const CashFlowStatement = ({ start, end }: { start: string; end: string }) => {
    const [data, setData] = useState<CashStatement | null>(null);
    const [error, setError] = useState('');
    useEffect(() => {
        setData(null); setError('');
        api.get('/reports/cash-flow/', { params: { start, end } })
            .then(res => setData(res.data))
            .catch(err => setError(err.response?.data?.error || 'The cash flow could not be loaded.'));
    }, [start, end]);
    if (error) return <p className="text-red-400" role="alert">{error}</p>;
    if (!data) return <p className="text-gray-500">Loading...</p>;

    const net = Number(data.totals.net_change);
    const unexplained = Number(data.unexplained);
    const step = (label: string, value: string, tone = 'text-white') => (
        <div>
            <p className="text-[11px] uppercase tracking-wide text-gray-500">{label}</p>
            <p className={`font-mono font-bold ${tone}`}>{value}</p>
        </div>
    );
    return (
        <div className="space-y-5">
            {/* Cash on hand at the start, what came in and went out, and at the end */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
                {step('Cash at start', money(Number(data.beginning_cash)))}
                <span className="text-gray-600">+</span>
                {step('Cash in', money(Number(data.totals.inflows)), 'text-green-400')}
                <span className="text-gray-600">−</span>
                {step('Cash out', money(Number(data.totals.outflows)))}
                {Math.abs(unexplained) >= 0.005 && (<>
                    <span className="text-gray-600">{unexplained < 0 ? '−' : '+'}</span>
                    {step('Not explained', money(Math.abs(unexplained)), 'text-amber-300')}
                </>)}
                <span className="text-gray-600">=</span>
                {step('Cash at end', money(Number(data.ending_cash)))}
                <span className={`text-xs ${net < 0 ? 'text-red-400' : 'text-green-400'}`}>
                    {net < 0 ? '▼' : '▲'} {money(Math.abs(net))} {net < 0 ? 'less' : 'more'} cash
                </span>
            </div>
            <StatementViews inflows={data.inflows} outflows={data.outflows} labels={CASH_LABELS} />
            <p className="text-xs text-gray-500">
                Cash is your checking, savings and cash accounts; moving money between them isn't counted. Credit card
                charges aren't cash until you pay the card. Pending and future-dated transactions aren't counted yet.
                {Math.abs(unexplained) >= 0.005 && ' "Not explained" is a change in balance with no transaction behind it, such as a corrected bank balance or a gap in imports.'}
            </p>
        </div>
    );
};

const Reports = () => {
    const [params, setParams] = useSearchParams();
    const tab = (TABS.find(([key]) => key === params.get('tab'))?.[0] ?? 'statement') as Tab;
    const [period, setPeriod] = useState<PeriodKey>('this_month');
    const [custom, setCustom] = useState(() => periodDates('this_month'));
    const dates = period === 'custom' ? custom : periodDates(period);
    const [report, setReport] = useState<Report | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!dates.start || !dates.end) return;
        setError('');
        api.get('/reports/', { params: dates })
            .then(res => setReport(res.data))
            .catch(err => { setReport(null); setError(err.response?.data?.error || 'The report could not be loaded.'); });
    }, [dates.start, dates.end]);

    const totals = report?.totals;
    const net = Number(totals?.net ?? 0);
    const input = 'bg-gray-800 border border-gray-700 rounded-lg text-white text-sm p-2';

    return (
        <div className="max-w-7xl mx-auto space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-white">Reports</h1>
                    {report && <p className="text-sm text-gray-400">{longDate(report.start)} – {longDate(report.end)}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <select value={period} onChange={e => setPeriod(e.target.value as PeriodKey)} aria-label="Dates" className={input}>
                        {PERIODS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                    {period === 'custom' && (<>
                        <input type="date" value={custom.start} onChange={e => setCustom({ ...custom, start: e.target.value })} aria-label="From" className={input} />
                        <span className="text-gray-500 text-sm">to</span>
                        <input type="date" value={custom.end} onChange={e => setCustom({ ...custom, end: e.target.value })} aria-label="To" className={input} />
                    </>)}
                </div>
            </div>

            <div className="flex gap-1 border-b border-gray-800 overflow-x-auto" role="tablist">
                {TABS.map(([key, label]) => (
                    <button key={key} role="tab" aria-selected={tab === key} onClick={() => setParams({ tab: key }, { replace: true })}
                        className={`px-3 sm:px-4 py-2 text-sm font-bold whitespace-nowrap border-b-2 -mb-px ${tab === key ? 'border-blue-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}>
                        {label}
                    </button>
                ))}
            </div>

            {error && <p className="text-red-400" role="alert">{error}</p>}
            {!report ? (!error && <p className="text-gray-500">Loading...</p>) : (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                        <Tile label="Income" value={money(Number(totals!.income))} />
                        <Tile label="Expenses" value={money(Number(totals!.expenses))} />
                        <Tile label="Net" value={`${net < 0 ? '−' : '+'}${money(Math.abs(net))}`} tone={net < 0 ? 'bad' : 'good'}
                            note={net < 0 ? 'Spent more than earned' : 'Left over'} />
                        <Tile label="Savings rate" value={totals!.savings_rate === null ? '—' : `${totals!.savings_rate}%`}
                            note={totals!.savings_rate === null ? 'No income in these dates' : 'Of income kept'} />
                    </div>
                    <section className="bg-gray-900 border border-gray-800 rounded-2xl p-3 sm:p-5">
                        {tab === 'statement' && <IncomeStatement report={report} />}
                        {tab === 'cashflow' && <CashFlowStatement start={dates.start} end={dates.end} />}
                    </section>
                    <p className="text-xs text-gray-500">
                        Counted as Budget to Actual counts them: transfers between your own accounts aren't income or spending,
                        split transactions count by their split lines, and refunds lower spending.
                    </p>
                </>
            )}
        </div>
    );
};

export default Reports;
