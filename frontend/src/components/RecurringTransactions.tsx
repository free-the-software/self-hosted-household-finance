// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { useEffect, useState } from 'react';
import { ChevronUpIcon, ChevronDownIcon, ArrowsUpDownIcon } from '@heroicons/react/24/outline'; // Added Icons
import { apiFetch } from '../api';
import { notify } from './Dialogs';
import AmountInput from './AmountInput';
import CategoryAllocation, { isSplitValid, splitRemaining, type SplitLine } from './CategoryAllocation';

// --- TYPES ---
interface SubCategory {
    id: number;
    name: string;
}

interface Category {
    id: number;
    name: string;
    type: string;
    subcategories: SubCategory[];
}

interface Account {
    account_id: number;
    name: string;
    closed_date?: string | null;
    active?: boolean;
}
const isClosed = (acc: Account) => Boolean(acc.closed_date) || acc.active === false;

interface RecurringTxn {
    id: number;
    name: string;
    amount: number;
    account: number | null;
    frequency: string;
    start_date: string;
    create_days_before: number;
    subcategory: number | null;
    category_name?: string;
    subcategory_name?: string;
    account_name?: string;
    // Split lines, signed as they'll be entered (negative for money out)
    splits?: { id?: number; subcategory: number; subcategory_name?: string; amount: number | string; memo: string }[];
}

const FREQUENCIES = [
    { value: 'WEEKLY', label: 'Weekly' },
    { value: 'BIWEEKLY', label: 'Bi-Weekly' },
    { value: 'SEMI_MONTHLY', label: 'Semi-Monthly' },
    { value: 'MONTHLY', label: 'Monthly' },
    { value: 'SEMI_ANNUALLY', label: 'Semi-Annually' },
    { value: 'ANNUALLY', label: 'Annually' },
];

// embedded: shown as Settings → Recurring, under Settings' own heading
export default function RecurringTransactions({ embedded = false }: { embedded?: boolean }) {
    const [recurring, setRecurring] = useState<RecurringTxn[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [loading, setLoading] = useState(true);

    // Dialog States
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isDeleteConfirm, setIsDeleteConfirm] = useState(false);

    // The transaction currently being edited/created
    const [currentTxn, setCurrentTxn] = useState<Partial<RecurringTxn>>({});
    // A split rule's lines carry their own signs, so its amount is signed too;
    // a rule with one category is entered as money in or out by that category
    const [splitMode, setSplitMode] = useState(false);
    const [splitRows, setSplitRows] = useState<SplitLine[]>([]);

    // --- SORTING STATES ---
    type SortField = 'name' | 'amount' | 'frequency' | 'account' | 'subcategory_name' | 'start_date' | 'create_days_before';
    const [sortConfig, setSortConfig] = useState<{ key: SortField, direction: 'asc' | 'desc' }>({ key: 'start_date', direction: 'asc' });

    const handleSort = (key: SortField) => {
        setSortConfig(prev => ({
            key,
            direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
        }));
    };

    // --- 1. FETCH DATA ---
    const fetchData = async () => {
        setLoading(true);
        // Each list on its own, so one that fails doesn't leave the others empty
        const load = async <T,>(url: string, set: (data: T) => void) => {
            try {
                const res = await apiFetch(url);
                if (!res.ok) throw new Error(`${url}: ${res.status}`);
                set(await res.json());
            } catch (err) {
                console.error("Error fetching data:", err);
            }
        };
        await Promise.all([
            load<RecurringTxn[]>('/api/recurring/', setRecurring),
            load<Category[]>('/api/categories/', setCategories),
            load<Account[]>('/api/accounts/', setAccounts),
        ]);
        setLoading(false);
    };

    useEffect(() => { fetchData(); }, []);

    // --- 2. HANDLERS ---
    const isIncome = (subId: number | null | undefined) =>
        Boolean(subId) && categories.some(cat => cat.type === 'INC' && cat.subcategories.some(sub => sub.id === subId));
    // The amount as it will be entered: what a split rule has, or signed by the category
    const signedAmount = () => {
        const amount = Number(currentTxn.amount ?? 0);
        if (splitMode || !Number.isFinite(amount)) return amount;
        return isIncome(currentTxn.subcategory) ? Math.abs(amount) : -Math.abs(amount);
    };

    const changeSplitMode = (on: boolean) => {
        // On: the amount takes its sign, as the lines will; off: back to one category
        const amount = Number(currentTxn.amount ?? 0);
        setCurrentTxn(current => ({ ...current, amount: on ? signedAmount() : Math.abs(amount) }));
        setSplitMode(on);
    };

    const handleRowClick = (txn: RecurringTxn) => {
        setCurrentTxn(txn);
        const lines = txn.splits ?? [];
        setSplitMode(lines.length > 0);
        setSplitRows(lines.map((line, index) => ({
            id: line.id ?? index + 1, subcategory: line.subcategory, subcategory_name: line.subcategory_name ?? '',
            amount: Number(line.amount), memo: line.memo ?? '',
        })));
        setIsModalOpen(true);
        setIsDeleteConfirm(false);
    };

    const handleAddNew = () => {
        setCurrentTxn({
            name: '',
            amount: 0,
            frequency: 'MONTHLY',
            start_date: new Date().toISOString().split('T')[0],
            create_days_before: 0,
            subcategory: null,
            account: accounts.find(acc => !isClosed(acc))?.account_id ?? null
        });
        setSplitMode(false);
        setSplitRows([]);
        setIsModalOpen(true);
        setIsDeleteConfirm(false);
    };

    const handleSave = async () => {
        // Basic Validation
        if (currentTxn.amount !== undefined && Number.isNaN(Number(currentTxn.amount))) {
            notify("Can't work out the amount: check the sum.");
            return;
        }
        if (!currentTxn.name || !currentTxn.amount || !currentTxn.account) {
            notify("Please fill in Name, Amount, and Account.");
            return;
        }
        if (splitMode) {
            if (splitRows.length < 2) { notify('A split needs at least two lines.'); return; }
            if (splitRows.some(row => !row.subcategory)) { notify('Choose a category for every split line.'); return; }
            if (splitRows.some(row => !Number.isFinite(Number(row.amount)))) { notify("A split amount can't be worked out: check the sum in it."); return; }
            if (!isSplitValid(Number(currentTxn.amount), splitRows)) {
                notify(`The split lines don't add up to the amount. Remaining: ${formatCurrency(splitRemaining(Number(currentTxn.amount), splitRows))}`);
                return;
            }
        }
        const payload = {
            ...currentTxn,
            subcategory: splitMode ? null : currentTxn.subcategory ?? null,
            splits: splitMode ? splitRows.map(row => ({ subcategory: row.subcategory, amount: Number(row.amount).toFixed(2), memo: row.memo || '' })) : [],
        };

        const method = currentTxn.id ? 'PUT' : 'POST';
        const url = currentTxn.id
            ? `/api/recurring/${currentTxn.id}/`
            : `/api/recurring/`;

        try {
            const res = await apiFetch(url, {
                method: method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                closeModal();
                fetchData();
            } else {
                // Not always JSON: a server error comes back as a page
                const err = await res.json().catch(() => null);
                console.error("Failed to save", res.status, err);
                const words = (why: unknown): string => typeof why === 'string' ? why
                    : Array.isArray(why) ? why.map(words).filter(Boolean).join(' ')
                    : why && typeof why === 'object' ? Object.values(why).map(words).join(' ') : '';
                const reasons = Object.entries(err || {}).map(([field, why]) => `${field}: ${words(why)}`);
                notify(`Could not save. ${reasons.join(' ') || `The server said error ${res.status}.`}`);
            }
        } catch (err) {
            console.error(err);
            notify(`Could not save: ${err instanceof Error ? err.message : String(err)}`);
        }
    };

    const handleDelete = async () => {
        if (!currentTxn.id) return;
        try {
            await apiFetch(`/api/recurring/${currentTxn.id}/`, { method: 'DELETE' });
            closeModal();
            fetchData();
        } catch (err) {
            console.error(err);
        }
    };

    const closeModal = () => {
        setIsModalOpen(false);
        setIsDeleteConfirm(false);
        setCurrentTxn({});
        setSplitMode(false);
        setSplitRows([]);
    };

    const formatCurrency = (val: number) => {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val);
    };

    const getFrequencyLabel = (val: string) => FREQUENCIES.find(f => f.value === val)?.label || val;
    
    const getAccountName = (id: number | null | undefined) => accounts.find(a => a.account_id === id)?.name || '-';

    // --- SORTING LOGIC ---
    const sortedRecurring = [...recurring].sort((a, b) => {
        let valA: any = a[sortConfig.key];
        let valB: any = b[sortConfig.key];

        // Translate IDs/Codes to human-readable strings before sorting
        if (sortConfig.key === 'account') {
            valA = getAccountName(a.account);
            valB = getAccountName(b.account);
        } else if (sortConfig.key === 'frequency') {
            valA = getFrequencyLabel(a.frequency);
            valB = getFrequencyLabel(b.frequency);
        }

        if (valA === undefined || valA === null) valA = '';
        if (valB === undefined || valB === null) valB = '';

        if (typeof valA === 'number' && typeof valB === 'number') {
            return sortConfig.direction === 'asc' ? valA - valB : valB - valA;
        }

        const strA = valA.toString().toLowerCase();
        const strB = valB.toString().toLowerCase();

        if (strA < strB) return sortConfig.direction === 'asc' ? -1 : 1;
        if (strA > strB) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
    });

    // --- HELPER COMPONENT FOR CLEAN HEADERS ---
    const SortableHeader = ({ label, field, align = 'left', className = '' }: { label: string, field: SortField, align?: 'left' | 'right' | 'center', className?: string }) => (
        <th 
            className={`px-3 sm:px-6 py-3 sm:py-4 font-medium cursor-pointer hover:text-white hover:bg-gray-800 transition-colors select-none ${className}`}
            onClick={() => handleSort(field)}
        >
            <div className={`flex items-center gap-2 ${align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : ''}`}>
                {label}
                <div className="flex flex-col">
                    {sortConfig.key === field ? (
                        sortConfig.direction === 'asc' ? 
                            <ChevronUpIcon className="w-3 h-3 text-blue-400 stroke-[3]" /> : 
                            <ChevronDownIcon className="w-3 h-3 text-blue-400 stroke-[3]" />
                    ) : (
                        <ArrowsUpDownIcon className="w-3 h-3 text-gray-600" />
                    )}
                </div>
            </div>
        </th>
    );

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap justify-between items-end gap-3">
                {embedded ? (
                    <p className="text-gray-400 text-sm">Bills and income that repeat: each is added as a pending transaction a few days before it's due.</p>
                ) : (
                    <div>
                        <h1 className="text-3xl font-bold text-white tracking-tight">Recurring Transactions</h1>
                        <p className="text-gray-400 mt-1 text-sm">Manage automated entries and bills</p>
                    </div>
                )}
                <button
                    data-tour="add-recurring"
                    onClick={handleAddNew}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-bold transition-colors"
                >
                    + Add Recurring Rule
                </button>
            </div>

            {/* --- TABLE --- */}
            <div className="relative overflow-x-auto shadow-md sm:rounded-lg border border-gray-800">
                <table className="w-full text-sm text-left text-gray-400">
                    <thead className="text-xs text-gray-400 uppercase bg-gray-900/50 border-b border-gray-800">
                        <tr>
                            {/* On a phone: name and amount, with the rest under them */}
                            <SortableHeader label="Name" field="name" />
                            <SortableHeader label="Amount" field="amount" align="right" />
                            <SortableHeader label="Frequency" field="frequency" className="hidden sm:table-cell" />
                            <SortableHeader label="Account" field="account" className="hidden sm:table-cell" />
                            <SortableHeader label="Category" field="subcategory_name" className="hidden sm:table-cell" />
                            <SortableHeader label="Next Date" field="start_date" className="hidden sm:table-cell" />
                            <SortableHeader label="Auto-Enter" field="create_days_before" className="hidden sm:table-cell" />
                        </tr>
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr><td colSpan={7} className="text-center py-8 text-gray-500">Loading rules...</td></tr>
                        ) : sortedRecurring.length === 0 ? (
                            <tr><td colSpan={7} className="text-center py-8 text-gray-500">No recurring transactions found.</td></tr>
                        ) : (
                            sortedRecurring.map((row) => (
                                <tr
                                    key={row.id}
                                    onClick={() => handleRowClick(row)}
                                    className="border-b transition-colors cursor-pointer bg-gray-800/50 border-gray-800 hover:bg-gray-700"
                                >
                                    <td className="px-3 sm:px-6 py-3 sm:py-4 text-white font-medium">
                                        {row.name}
                                        <div className="sm:hidden mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal">
                                            <span className="text-purple-400 font-bold">{getFrequencyLabel(row.frequency)}</span>
                                            <span className="text-gray-400">next <span className="font-mono text-gray-300">{row.start_date}</span></span>
                                            <span className="text-gray-400">{getAccountName(row.account)}</span>
                                        </div>
                                    </td>
                                    <td className="px-3 sm:px-6 py-3 sm:py-4 font-bold font-mono text-right text-white align-top sm:align-middle whitespace-nowrap">
                                        {formatCurrency(Number(row.amount))}
                                        <div className="sm:hidden mt-1 text-xs font-normal font-sans text-gray-400">{row.splits?.length ? 'Split' : row.subcategory_name || '-'}</div>
                                    </td>
                                    <td className="hidden sm:table-cell px-6 py-4">
                                        <span className="bg-purple-900/30 text-purple-400 border border-purple-500/30 px-2 py-1 rounded text-xs font-bold">
                                            {getFrequencyLabel(row.frequency)}
                                        </span>
                                    </td>
                                    <td className="hidden sm:table-cell px-6 py-4">
                                        <span className="bg-gray-700 text-gray-300 text-xs font-medium px-2.5 py-0.5 rounded border border-gray-600">
                                            {getAccountName(row.account)}
                                        </span>
                                    </td>
                                    <td className="hidden sm:table-cell px-6 py-4">{row.splits?.length ? 'Split' : row.subcategory_name || '-'}</td>
                                    <td className="hidden sm:table-cell px-6 py-4 font-mono text-gray-300">
                                        {row.start_date}
                                    </td>
                                    <td className="hidden sm:table-cell px-6 py-4 text-xs">
                                        {row.create_days_before === 0
                                            ? <span className="text-green-400">On Due Date</span>
                                            : <span className="text-blue-400">{row.create_days_before} Days Before</span>}
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* --- MODAL POPUP --- */}
            {isModalOpen && (
                // On a phone it fills the screen; on a computer it's a window
                <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 sm:p-4">
                    <div className="bg-gray-900 sm:border border-gray-800 sm:rounded-xl shadow-2xl w-full max-w-lg overflow-hidden h-full sm:h-auto sm:max-h-[90vh] overflow-y-auto">
                        
                        {/* Header */}
                        <div className="px-4 py-3 sm:p-6 border-b border-gray-800 flex justify-between items-center sticky top-0 bg-gray-900 z-10">
                            <h2 className="text-xl font-bold text-white">
                                {isDeleteConfirm ? 'Confirm Deletion' : (currentTxn.id ? 'Edit Rule' : 'New Recurring Rule')}
                            </h2>
                            <button onClick={closeModal} className="text-gray-500 hover:text-white text-2xl leading-none">&times;</button>
                        </div>

                        {/* Content */}
                        {isDeleteConfirm ? (
                             <div className="p-8 text-center space-y-4">
                                <div className="text-red-500 mb-4">
                                    <svg className="w-16 h-16 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                </div>
                                <h3 className="text-xl font-bold text-white">Delete {currentTxn.name}?</h3>
                                <p className="text-gray-400">This will stop future transactions from being created. Existing history will remain.</p>
                                <div className="flex justify-center space-x-4 mt-8 pt-4">
                                    <button onClick={() => setIsDeleteConfirm(false)} className="px-6 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600">Cancel</button>
                                    <button onClick={handleDelete} className="px-6 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700">Yes, Delete</button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="p-4 sm:p-6 space-y-4 text-left">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Transaction Name</label>
                                            <input
                                                type="text"
                                                value={currentTxn.name || ''}
                                                onChange={(e) => setCurrentTxn({...currentTxn, name: e.target.value})}
                                                className="w-full bg-gray-800 border-gray-700 rounded-lg text-white p-2 focus:ring-2 focus:ring-blue-600 outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Amount</label>
                                            <div className="flex">
                                                {/* A split rule is signed: ± flips it between money out and money in */}
                                                {splitMode && (
                                                    <button type="button"
                                                        onClick={() => setCurrentTxn(current => ({ ...current, amount: -Number(current.amount ?? 0) }))}
                                                        aria-label="Switch between money out and money in"
                                                        title="Switch between money out (−) and money in (+)"
                                                        className="px-2.5 bg-gray-800 border border-r-0 border-gray-700 rounded-l-lg text-white font-bold hover:bg-gray-700">
                                                        ±
                                                    </button>
                                                )}
                                                <AmountInput
                                                    value={Number(currentTxn.amount ?? 0)}
                                                    blankZero
                                                    onChange={amount => setCurrentTxn(current => ({...current, amount}))}
                                                    className={`w-full min-w-0 bg-gray-800 border-gray-700 text-white p-2 focus:ring-2 focus:ring-blue-600 outline-none text-right font-mono ${splitMode ? 'rounded-r-lg' : 'rounded-lg'}`}
                                                    placeholder="0.00"
                                                />
                                            </div>
                                            <p className="text-xs text-gray-500 mt-1">
                                                {Number.isNaN(Number(currentTxn.amount)) ? <span className="text-red-400">Can't work that out</span>
                                                    : splitMode ? (Number(currentTxn.amount) < 0 ? 'Money out' : 'Money in')
                                                    : 'In or out by its category'}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Account</label>
                                            <select
                                                value={currentTxn.account?.toString() || ''}
                                                onChange={(e) => setCurrentTxn({...currentTxn, account: Number(e.target.value)})}
                                                className="w-full bg-gray-800 border-gray-700 rounded-lg text-white p-2 focus:ring-2 focus:ring-blue-600 outline-none"
                                            >
                                                {/* No new bills or income in a closed account; one already
                                                    set up there keeps showing it */}
                                                {accounts.filter(acc => !isClosed(acc) || (currentTxn.id && acc.account_id === currentTxn.account)).map(acc => (
                                                    <option key={acc.account_id} value={acc.account_id}>{acc.name}{isClosed(acc) ? ' - closed' : ''}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Frequency</label>
                                            <select
                                                value={currentTxn.frequency || 'MONTHLY'}
                                                onChange={(e) => setCurrentTxn({...currentTxn, frequency: e.target.value})}
                                                className="w-full bg-gray-800 border-gray-700 rounded-lg text-white p-2 focus:ring-2 focus:ring-blue-600 outline-none"
                                            >
                                                {FREQUENCIES.map(f => (
                                                    <option key={f.value} value={f.value}>{f.label}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Next Due Date</label>
                                            <input
                                                type="date"
                                                value={currentTxn.start_date || ''}
                                                onChange={(e) => setCurrentTxn({...currentTxn, start_date: e.target.value})}
                                                className="w-full bg-gray-800 border-gray-700 rounded-lg text-white p-2 focus:ring-2 focus:ring-blue-600 outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Auto-Enter (Days Before)</label>
                                            <input
                                                type="number"
                                                value={currentTxn.create_days_before}
                                                onChange={(e) => setCurrentTxn({...currentTxn, create_days_before: parseInt(e.target.value) || 0})}
                                                className="w-full bg-gray-800 border-gray-700 rounded-lg text-white p-2 focus:ring-2 focus:ring-blue-600 outline-none"
                                            />
                                        </div>
                                    </div>

                                    <CategoryAllocation
                                        amount={Number(currentTxn.amount ?? 0)}
                                        subcategory={currentTxn.subcategory}
                                        onSubcategoryChange={id => setCurrentTxn(current => ({ ...current, subcategory: id }))}
                                        splitMode={splitMode}
                                        onSplitModeChange={changeSplitMode}
                                        splitRows={splitRows}
                                        onSplitRowsChange={setSplitRows}
                                        categories={categories}
                                        selectId="recurringSubcategory"
                                        startAmount={signedAmount()}
                                    />
                                </div>

                                {/* Footer */}
                                <div className="px-4 py-3 sm:p-6 bg-gray-800/30 flex justify-between items-center border-t border-gray-800">
                                    <div>
                                        {currentTxn.id && (
                                            <button
                                                onClick={() => setIsDeleteConfirm(true)}
                                                className="text-red-400 hover:text-red-300 text-sm font-bold"
                                            >
                                                Delete Rule
                                            </button>
                                        )}
                                    </div>
                                    <div className="flex space-x-3">
                                        <button onClick={closeModal} className="px-4 py-2 text-gray-400 font-medium hover:text-white transition-colors">Cancel</button>
                                        <button onClick={handleSave} className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg transition-colors">
                                            {currentTxn.id ? 'Update Rule' : 'Create Rule'}
                                        </button>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}