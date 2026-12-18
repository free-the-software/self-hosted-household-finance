// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { Fragment, useEffect, useMemo, useState } from 'react';
import type React from 'react';
import { XMarkIcon } from '@heroicons/react/24/outline';
import api from '../api';
import { notify } from './Dialogs';

// Budget to Actual → Plan {year} → Review: the year's budget, category by
// category, to check and change before anything is saved. Each category can
// take a different approach (the 3-year modified average, last year's actual,
// last year's budget, or blank); every approach is worked out up front
// (finance/budget_suggestions.py review), so switching one is instant.

type Approach = 'suggested' | 'actual_monthly' | 'actual_average' | 'budget' | 'blank';
interface OneOff { id: string; date: string; description: string; amount: string; }
interface Worked { months: string[]; reasons: string[]; one_offs: OneOff[]; }
interface Row {
    subcategory: number; name: string; category: string; kind: 'EXP' | 'INC';
    history: { label: string; total: string }[]; existing_budget: string;
    approaches: Partial<Record<Approach, Worked>>;
}
interface Result { year: number; blocks: string[]; unavailable: Partial<Record<Approach, string>>; rows: Row[]; }
// approach: how this category is worked out; take: keep it; addBack: one-offs
// added back in; months: the twelve amounts as edited (null: as worked out);
// total and shape: the year's total while it's being typed, and the months it's spread like
interface Choice { approach: Approach; take: boolean; addBack: string[]; months: string[] | null; total: string | null; shape: number[] | null; }
export interface QuickPlan {
    source: string; label: string; income_percent: number; expense_percent: number;
    rounding: number; kinds: string[]; mode: 'fill' | 'replace';
    perCategory: boolean;       // each subcategory picks its own approach in the review
}

const APPROACHES: [Approach, string][] = [
    ['suggested', "Last 3 years' actual, modified average"],
    ['actual_monthly', "Last year's actual, month by month"],
    ['actual_average', "Last year's actual, averaged"],
    ['budget', "Last year's budget"],
    ['blank', 'Blank'],
];
const money = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const cents = (value: number) => Math.round(value * 100) / 100;
// Number boxes without the browser's up and down arrows (typing still works)
const NO_SPINNERS = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Budgets are positive, for income and expenses alike: the minus key (and the
// number box's other non-digits) is ignored, and a pasted minus is dropped
export const positiveOnly = {
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => { if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault(); },
};
const noMinus = (text: string) => text.replace(/-/g, '');
const asAmount = (text: string) => { const n = Number.parseFloat(text); return Number.isFinite(n) && n > 0 ? n : 0; };

const NO_WORK: Worked = { months: Array(12).fill('0'), reasons: [], one_offs: [] };
const worked = (row: Row, choice: Choice): Worked => row.approaches[choice.approach] ?? NO_WORK;

// The twelve months a row would set: as edited, or as its approach works
// them out, plus any one-offs added back (spread over the year)
const monthsFor = (row: Row, choice: Choice): number[] => {
    if (choice.months) return choice.months.map(asAmount).map(cents);
    const work = worked(row, choice);
    const added = work.one_offs.filter(o => choice.addBack.includes(o.id)).reduce((sum, o) => sum + Number(o.amount), 0);
    return work.months.map(m => cents(Number(m) + added / 12));
};

// A year's total spread across twelve months in a given shape (evenly if it has none), to the cent
const spread = (total: number, shape: number[]) => {
    const sum = shape.reduce((a, b) => a + b, 0);
    const months = shape.map(m => cents(sum > 0 ? total * m / sum : total / 12));
    months[11] = cents(months[11] + total - months.reduce((a, b) => a + b, 0));    // any rounding left over
    return months;
};

const BudgetSuggestions = ({ year, plan, onClose, onDone }: { year: number; plan: QuickPlan; onClose: () => void; onDone: () => void }) => {
    const [years, setYears] = useState(3);
    const [recent, setRecent] = useState(true);
    const [rounding, setRounding] = useState(plan.rounding);
    const [incomePercent, setIncomePercent] = useState(String(plan.income_percent));
    const [expensePercent, setExpensePercent] = useState(String(plan.expense_percent));
    const [kinds, setKinds] = useState(plan.kinds.length === 1 ? plan.kinds[0] : 'both');
    const [startWith, setStartWith] = useState<Approach>((plan.source as Approach) || 'suggested');
    const [result, setResult] = useState<Result | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const [choices, setChoices] = useState<Record<number, Choice>>({});
    const [mode, setMode] = useState<'fill' | 'replace'>(plan.mode);
    const [saving, setSaving] = useState(false);
    // The modified average's name follows the History choice
    const nameOf = (approach: Approach) => approach !== 'suggested'
        ? APPROACHES.find(([a]) => a === approach)?.[1] ?? approach
        : years === 1 ? "Last 12 months' actual, modified average" : `Last ${years} years' actual, modified average`;
    // Per sub-category: first choose each one's approach, then review the amounts
    const [step, setStep] = useState<'choose' | 'review'>(plan.perCategory ? 'choose' : 'review');
    const choosing = step === 'choose';

    // The approach a row starts with: the chosen one, or the first that can be worked out
    const firstAvailable = (row: Row, wanted: Approach): Approach =>
        row.approaches[wanted] ? wanted : (APPROACHES.map(([a]) => a).find(a => row.approaches[a]) ?? 'blank');
    const fresh = (row: Row, wanted: Approach): Choice =>
        ({ approach: firstAvailable(row, wanted), take: true, addBack: [], months: null, total: null, shape: null });

    useEffect(() => {
        setLoading(true);
        setError('');
        const percent = (text: string) => Number.parseFloat(text) || 0;
        api.get('/budgets/review/', {
            params: { year, years, recent: recent ? 1 : 0, yearly: 'as_paid', rounding, income_percent: percent(incomePercent), expense_percent: percent(expensePercent) },
        })
            .then(res => {
                setResult(res.data);
                // Keep each row's approach and edits when an option changes
                setChoices(current => Object.fromEntries(res.data.rows.map((r: Row) =>
                    [r.subcategory, current[r.subcategory] ?? fresh(r, startWith)])));
            })
            .catch(err => { setResult(null); setError(err.response?.data?.error || 'Could not work out the budget.'); })
            .finally(() => setLoading(false));
    }, [year, years, recent, rounding, incomePercent, expensePercent]);

    const shown = useMemo(() => (result?.rows ?? []).filter(r => kinds === 'both' || r.kind === kinds), [result, kinds]);
    const choiceOf = (row: Row) => choices[row.subcategory] ?? fresh(row, startWith);
    const change = (row: Row, update: Partial<Choice>) =>
        setChoices(current => ({ ...current, [row.subcategory]: { ...(current[row.subcategory] ?? fresh(row, startWith)), ...update } }));
    // A new approach starts the row over: its own months, no edits or add-backs
    const setApproach = (row: Row, approach: Approach) =>
        change(row, { approach, addBack: [], months: null, total: null, shape: null });
    const setEveryApproach = (approach: Approach) => {
        setStartWith(approach);
        setChoices(current => Object.fromEntries((result?.rows ?? []).map(r =>
            [r.subcategory, { ...(current[r.subcategory] ?? fresh(r, approach)), approach: firstAvailable(r, approach), addBack: [], months: null, total: null, shape: null }])));
    };
    const editMonth = (row: Row, choice: Choice, index: number, text: string) => {
        const months = (choice.months ?? monthsFor(row, choice).map(m => m.toFixed(2))).slice();
        months[index] = text;
        change(row, { months });
    };
    // Copy one month's amount on to December, or into the whole year
    const fillFrom = (row: Row, choice: Choice, index: number, wholeYear: boolean) => {
        const months = (choice.months ?? monthsFor(row, choice).map(m => m.toFixed(2))).slice();
        const value = months[index];
        for (let m = wholeYear ? 0 : index; m < 12; m++) months[m] = value;
        change(row, { months, total: null, shape: null });
    };
    // The month box being typed in, which shows the copy buttons
    const [activeCell, setActiveCell] = useState<string | null>(null);
    const startTotal = (row: Row, choice: Choice) => change(row, { shape: monthsFor(row, choice), total: null });
    const editTotal = (row: Row, choice: Choice, text: string) => {
        const shape = choice.shape ?? monthsFor(row, choice);
        change(row, { total: text, shape, months: spread(asAmount(text), shape).map(m => m.toFixed(2)) });
    };
    const toggleOneOff = (row: Row, choice: Choice, one: OneOff, on: boolean) => {
        const addBack = on ? [...choice.addBack, one.id] : choice.addBack.filter(id => id !== one.id);
        // Already edited: the one-off is added to (or taken from) each month
        const months = choice.months && choice.months.map(m => Math.max(0, asAmount(m) + (on ? 1 : -1) * Number(one.amount) / 12).toFixed(2));
        change(row, { addBack, months });
    };

    const totals = useMemo(() => {
        const sum = { income: 0, expenses: 0 };
        // Each month's savings: income less expenses, for the categories ticked
        const savingsByMonth = Array(12).fill(0);
        for (const row of shown) {
            const choice = choiceOf(row);
            if (!choice.take) continue;
            const months = monthsFor(row, choice);
            const yearTotal = months.reduce((a, b) => a + b, 0);
            if (row.kind === 'INC') sum.income += yearTotal; else sum.expenses += yearTotal;
            months.forEach((amount, m) => { savingsByMonth[m] += row.kind === 'INC' ? amount : -amount; });
        }
        return { ...sum, savingsByMonth: savingsByMonth.map(cents) };
    }, [shown, choices]);

    const apply = async () => {
        const rows = shown.filter(r => choiceOf(r).take)
            .map(r => ({ subcategory: r.subcategory, months: monthsFor(r, choiceOf(r)).map(m => m.toFixed(2)) }));
        if (!rows.length) { notify('Tick at least one category to apply.'); return; }
        setSaving(true);
        try {
            const res = await api.post('/budgets/apply-suggestions/', { year, mode, rows });
            notify(`${year}'s budget is set: ${res.data.months_set} month amounts set${res.data.months_kept ? `, ${res.data.months_kept} kept` : ''}.`, 'info');
            onDone();
        } catch (err: any) {
            notify(err.response?.data?.error || 'Could not apply the budget.');
        } finally {
            setSaving(false);
        }
    };

    const control = 'bg-gray-800 border border-gray-700 rounded-lg text-white p-1.5 text-sm';
    const percentBox = 'w-16 bg-gray-800 border border-gray-700 rounded-lg text-white p-1.5 text-sm text-right';
    const sections: [Row['kind'], string][] = [['INC', 'Income'], ['EXP', 'Expenses']];
    const savings = totals.income - totals.expenses;
    const unavailable = result?.unavailable ?? {};

    return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="review-title">
            <div className={`bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-full ${choosing ? 'max-w-5xl' : 'max-w-[110rem]'} max-h-[95vh] flex flex-col overflow-hidden`}>
                <div className="p-5 border-b border-gray-800 bg-gray-950 flex justify-between items-start gap-4">
                    <div>
                        <h2 id="review-title" className="text-lg font-bold text-white">
                            {choosing ? `Choose an approach for each sub-category (${year})` : `Review ${year}'s budget`}
                        </h2>
                        <p className="text-xs text-gray-400 mt-1">
                            {choosing
                                ? 'Pick how each sub-category is worked out. Next, you review the amounts before anything is saved.'
                                : 'Change any amount, and tick what to keep. Nothing is saved until you apply.'}
                        </p>
                    </div>
                    <button onClick={onClose} className="text-gray-500 hover:text-white" aria-label="Close"><XMarkIcon className="w-6 h-6" /></button>
                </div>

                <div className="px-5 py-3 border-b border-gray-800 space-y-2 text-sm text-gray-300">
                    {/* What is budgeted and how */}
                    <div className="flex flex-wrap gap-x-6 gap-y-2 items-center">
                    {(!plan.perCategory || choosing) && <label className="flex items-center gap-2">{plan.perCategory ? 'Set every sub-category to' : 'Approach'}
                        <select value={startWith} onChange={e => setEveryApproach(e.target.value as Approach)} className={control}>
                            {APPROACHES.map(([value]) => (
                                <option key={value} value={value} disabled={!!unavailable[value]}>{nameOf(value)}</option>
                            ))}
                        </select>
                    </label>}
                    <label className="flex items-center gap-2">Show
                        <select value={kinds} onChange={e => setKinds(e.target.value)} className={control}>
                            <option value="both">Income and expenses</option>
                            <option value="EXP">Expenses only</option>
                            <option value="INC">Income only</option>
                        </select>
                    </label>
                    </div>
                    {/* Adjusting the amounts */}
                    <div className="flex flex-wrap gap-x-6 gap-y-2 items-center">
                    <label className="flex items-center gap-2">Change income by
                        <input inputMode="decimal" value={incomePercent} onChange={e => setIncomePercent(e.target.value)} className={percentBox} aria-label="Change income by, percent" />%
                    </label>
                    <label className="flex items-center gap-2">Change expenses by
                        <input inputMode="decimal" value={expensePercent} onChange={e => setExpensePercent(e.target.value)} className={percentBox} aria-label="Change expenses by, percent" />%
                    </label>
                    <label className="flex items-center gap-2">Round each month to
                        <select value={rounding} onChange={e => setRounding(Number(e.target.value))} className={control}>
                            <option value={0}>nearest 0.01</option><option value={1}>$1</option><option value={10}>$10</option><option value={100}>$100</option>
                        </select>
                    </label>
                    </div>
                    {/* The modified average's own settings */}
                    <div className="flex flex-wrap gap-x-6 gap-y-2 items-center">
                    <span className="text-xs text-gray-500">For the modified average:</span>
                    <label className="flex items-center gap-2">History
                        <select value={years} onChange={e => setYears(Number(e.target.value))} className={control}>
                            <option value={1}>1 year</option><option value={2}>2 years</option><option value={3}>3 years</option>
                        </select>
                    </label>
                    {/* Only meaningful with more than one year to weigh */}
                    {years > 1 && <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={recent} onChange={e => setRecent(e.target.checked)} />
                        Recent years count more
                    </label>}
                    </div>
                    {/* Warnings, on a row of their own */}
                    {unavailable.suggested && (
                        <p className="text-xs text-amber-300">The modified average isn't available: {unavailable.suggested}</p>
                    )}
                </div>

                <div className="flex-1 overflow-auto">
                    {loading && !result ? <p className="p-5 text-gray-400">Working it out...</p> : error ? (
                        <p className="p-5 text-amber-300">{error}</p>
                    ) : result && choosing ? (
                        <table className={`w-full text-sm ${loading ? 'opacity-60' : ''}`}>
                            <thead className="sticky top-0 z-10 bg-gray-900 text-xs uppercase text-gray-500">
                                <tr>
                                    <th className="p-2 text-left">Sub-category</th>
                                    <th className="p-2 text-right whitespace-nowrap">{result.blocks.length ? 'Last 12 months' : `${year - 1} actual`}</th>
                                    <th className="p-2 text-left">Approach</th>
                                    <th className="p-2 text-right whitespace-nowrap">{year} budget</th>
                                </tr>
                            </thead>
                            <tbody>
                                {sections.map(([kind, title]) => {
                                    const rows = shown.filter(r => r.kind === kind);
                                    if (!rows.length) return null;
                                    return (
                                        <Fragment key={kind}>
                                            <tr><td colSpan={4} className="px-2 pt-4 pb-1 text-xs font-bold uppercase text-gray-500">{title}</td></tr>
                                            {rows.map(row => {
                                                const choice = choiceOf(row);
                                                const yearTotal = monthsFor(row, choice).reduce((a, b) => a + b, 0);
                                                return (
                                                    <tr key={row.subcategory} className="border-t border-gray-800">
                                                        <td className="p-2">
                                                            <span className="text-white">{row.name}</span>
                                                            <span className="text-xs text-gray-500 ml-2">{row.category}</span>
                                                        </td>
                                                        <td className="p-2 text-right font-mono text-gray-300">{money(Number(row.history[0]?.total ?? 0))}</td>
                                                        <td className="p-2">
                                                            <select value={choice.approach} onChange={e => setApproach(row, e.target.value as Approach)}
                                                                aria-label={`How ${row.name} is worked out`}
                                                                className="w-full max-w-xs bg-gray-800 border border-gray-700 rounded-md text-gray-200 px-1.5 py-1 text-sm">
                                                                {APPROACHES.map(([value]) => (
                                                                    <option key={value} value={value} disabled={!row.approaches[value]}>{nameOf(value)}</option>
                                                                ))}
                                                            </select>
                                                        </td>
                                                        <td className="p-2 text-right font-mono text-white">{money(yearTotal)}</td>
                                                    </tr>
                                                );
                                            })}
                                        </Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    ) : result && (
                        <table className={`w-full text-sm ${loading ? 'opacity-60' : ''}`}>
                            <thead className="sticky top-0 z-10 bg-gray-900 text-xs uppercase text-gray-500">
                                <tr>
                                    <th className="p-2 w-8"><span className="sr-only">Keep</span></th>
                                    <th className="p-2 text-left min-w-[16rem]">Category</th>
                                    <th className="p-2 text-right whitespace-nowrap">{result.blocks.length ? 'Last 12 months' : `${year - 1} actual`}</th>
                                    {MONTHS.map(m => <th key={m} className="p-1 text-right">{m}</th>)}
                                    <th className="p-2 text-right whitespace-nowrap">{year} budget</th>
                                </tr>
                            </thead>
                            <tbody>
                                {kinds === 'both' && (
                                    <tr className="bg-gray-950/60">
                                        <td className="p-2" />
                                        <td className="p-2">
                                            <div className="text-white font-bold">Savings</div>
                                            <div className="text-xs text-gray-500">Income less expenses, as budgeted below</div>
                                        </td>
                                        <td className="p-2" />
                                        {totals.savingsByMonth.map((amount, m) => (
                                            <td key={MONTHS[m]} className={`p-1 text-right font-mono text-xs font-bold ${amount >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                                                {money(amount)}
                                            </td>
                                        ))}
                                        <td className={`p-2 text-right font-mono text-xs font-bold ${savings >= 0 ? 'text-green-400' : 'text-red-400'}`}>{money(savings)}</td>
                                    </tr>
                                )}
                                {sections.map(([kind, title]) => {
                                    const rows = shown.filter(r => r.kind === kind);
                                    if (!rows.length) return null;
                                    return (
                                        <Fragment key={kind}>
                                            <tr><td colSpan={16} className="px-2 pt-4 pb-1 text-xs font-bold uppercase text-gray-500">{title}</td></tr>
                                            {rows.map(row => {
                                                const choice = choiceOf(row);
                                                const work = worked(row, choice);
                                                const months = monthsFor(row, choice);
                                                const yearTotal = months.reduce((a, b) => a + b, 0);
                                                const last = Number(row.history[0]?.total ?? 0);
                                                const cell = 'w-20 bg-gray-800 border border-gray-700 rounded-md text-white px-1.5 py-1 text-right font-mono text-xs ' + NO_SPINNERS;
                                                return (
                                                    <tr key={row.subcategory} className={`border-t border-gray-800 align-top ${choice.take ? '' : 'opacity-40'}`}>
                                                        <td className="p-2">
                                                            <input type="checkbox" checked={choice.take} onChange={e => change(row, { take: e.target.checked })}
                                                                aria-label={`Keep ${row.name}`} />
                                                        </td>
                                                        <td className="p-2">
                                                            <div className="text-white">{row.name}</div>
                                                            <div className="text-xs text-gray-500">{row.category}</div>
                                                            {plan.perCategory && (
                                                                <div className="text-xs text-blue-300 mt-0.5">{nameOf(choice.approach)}</div>
                                                            )}
                                                            {Number(row.existing_budget) > 0 && (
                                                                <div className="text-xs text-amber-300/80 mt-1">Already budgeted: {money(Number(row.existing_budget))}</div>
                                                            )}
                                                            <div className="text-xs text-gray-400 mt-1 space-y-0.5">
                                                                {work.reasons.map(reason => <div key={reason}>{reason}</div>)}
                                                                {work.one_offs.map(one => (
                                                                    <label key={one.id} className="flex items-center gap-2 text-gray-300 cursor-pointer">
                                                                        <input type="checkbox" checked={choice.addBack.includes(one.id)}
                                                                            onChange={e => toggleOneOff(row, choice, one, e.target.checked)} />
                                                                        Add back {money(Number(one.amount))} ({one.description || 'no description'}, {one.date})
                                                                    </label>
                                                                ))}
                                                                {choice.months && (
                                                                    <button type="button" onClick={() => change(row, { months: null, total: null, shape: null })}
                                                                        className="text-blue-400 hover:text-blue-300 underline">reset to the worked-out amounts</button>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="p-2 text-right font-mono text-gray-300 whitespace-nowrap">
                                                            {money(last)}
                                                            <div className="text-xs text-gray-500">{money(last / 12)}/mo</div>
                                                        </td>
                                                        {months.map((amount, index) => (
                                                            <td key={MONTHS[index]} className="p-1">
                                                                {/* The copy buttons hang just under this box, not the (tall) cell */}
                                                                <div className="relative">
                                                                <input type="number" min="0" step="0.01" aria-label={`${row.name}, ${MONTHS[index]} ${year}`}
                                                                    value={choice.months ? choice.months[index] : String(amount)}
                                                                    {...positiveOnly}
                                                                    onFocus={() => setActiveCell(`${row.subcategory}-${index}`)}
                                                                    onBlur={() => setActiveCell(current => current === `${row.subcategory}-${index}` ? null : current)}
                                                                    onChange={e => editMonth(row, choice, index, noMinus(e.target.value))}
                                                                    className={cell} />
                                                                {activeCell === `${row.subcategory}-${index}` && (
                                                                    // mousedown, not click: it runs before the box loses focus and hides these
                                                                    <div className="absolute z-20 left-0 top-full mt-0.5 flex gap-1 whitespace-nowrap">
                                                                        {index < 11 && (
                                                                            <button type="button" onMouseDown={e => { e.preventDefault(); fillFrom(row, choice, index, false); }}
                                                                                title={`Copy ${MONTHS[index]}'s amount to every month from ${MONTHS[index]} to December`}
                                                                                className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-600 text-white hover:bg-blue-500 shadow">→ Dec</button>
                                                                        )}
                                                                        <button type="button" onMouseDown={e => { e.preventDefault(); fillFrom(row, choice, index, true); }}
                                                                            title={`Copy ${MONTHS[index]}'s amount to all twelve months`}
                                                                            className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-600 text-white hover:bg-blue-500 shadow">All year</button>
                                                                    </div>
                                                                )}
                                                                </div>
                                                            </td>
                                                        ))}
                                                        <td className="p-2 text-right">
                                                            <input type="number" min="0" step="1" aria-label={`${row.name}, ${year} budget`}
                                                                value={choice.total ?? String(cents(yearTotal))}
                                                                onFocus={() => startTotal(row, choice)}
                                                                {...positiveOnly}
                                                                onChange={e => editTotal(row, choice, noMinus(e.target.value))}
                                                                onBlur={() => change(row, { total: null, shape: null })}
                                                                className={`w-28 bg-gray-800 border border-gray-700 rounded-md text-white px-1.5 py-1 text-right font-mono text-xs font-bold ${NO_SPINNERS}`} />
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>

                <div className="p-4 border-t border-gray-800 bg-gray-950 flex flex-wrap gap-4 items-center justify-between">
                    <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                        <span className="text-gray-400">Income <span className="font-mono text-green-400">{money(totals.income)}</span></span>
                        <span className="text-gray-400">Expenses <span className="font-mono text-red-300">{money(totals.expenses)}</span></span>
                        <span className="text-gray-400">Left to save <span className={`font-mono font-bold ${savings >= 0 ? 'text-green-400' : 'text-red-400'}`}>{money(savings)}</span></span>
                    </div>
                    {choosing ? (
                    <div className="flex flex-wrap gap-3 items-center">
                        <button onClick={onClose} className="px-4 py-2 text-gray-300 hover:text-white">Cancel</button>
                        <button onClick={() => setStep('review')} disabled={loading || !result}
                            className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-lg">
                            Next: review amounts
                        </button>
                    </div>
                    ) : (
                    <div className="flex flex-wrap gap-3 items-center">
                        {plan.perCategory && (
                            <button onClick={() => setStep('choose')} className="px-4 py-2 text-gray-300 hover:text-white">Back</button>
                        )}
                        <select value={mode} onChange={e => setMode(e.target.value as 'fill' | 'replace')} className={control} aria-label="Months already budgeted">
                            <option value="fill">Keep months already budgeted</option>
                            <option value="replace">Replace these categories' {year} budgets</option>
                        </select>
                        <button onClick={onClose} className="px-4 py-2 text-gray-300 hover:text-white">Cancel</button>
                        <button onClick={apply} disabled={saving || loading || !result}
                            className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-lg">
                            {saving ? 'Applying...' : `Apply to ${year}`}
                        </button>
                    </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default BudgetSuggestions;
