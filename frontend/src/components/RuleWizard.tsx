// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { useState } from 'react';
import { PlusCircleIcon, TrashIcon } from '@heroicons/react/24/outline';
import api from '../api';
import { notify } from './Dialogs';
import type { CategoryGroup } from './CategoryAllocation';

// Create Rule, and Review Matches to apply it to past transactions.
// Shared by the register's edit window and the Import Inbox's.

interface RuleCondition { field: string; operator: string; value: string; }
interface Match {
    id: number; date: string; description: string; amount: number; account_name: string;
    subcategory_name: string; splits?: unknown[]; linked_transaction?: number | null;
}
// What the new rule does, for the window that opened it
export interface CreatedRule { subcategory: number; clean_merchant_name: string; inbox_updated: number[]; }

const formatCurrency = (val: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val);

const RuleWizard = ({ match, rename, subcategory, categories, onClose, onCreated, inboxDefault = false }: {
    // The merchant text to match, the payee to rename it to, and the category to start from
    match: string; rename: string; subcategory: number | null | undefined;
    categories: CategoryGroup[]; onClose: () => void; onCreated: (rule: CreatedRule) => void;
    // Whether "also the Import Inbox" starts ticked
    inboxDefault?: boolean;
}) => {
    const [toInbox, setToInbox] = useState(inboxDefault);
    const [previewing, setPreviewing] = useState(false);
    const [matches, setMatches] = useState<Match[]>([]);
    const [selectedMatchIds, setSelectedMatchIds] = useState<number[]>([]);
    const [ruleFormData, setRuleFormData] = useState({
        rule_name: match, conditions: [{ field: 'name', operator: 'contains', value: match }] as RuleCondition[],
        logic_operator: 'AND', clean_merchant_name: rename, subcategory: subcategory || 0, apply_to_history: false,
    });
    const subcategories = categories.flatMap(cat => cat.subcategories);

    const addRuleCondition = () => setRuleFormData(prev => ({ ...prev, conditions: [...prev.conditions, { field: 'name', operator: 'contains', value: '' }] }));
    const removeRuleCondition = (index: number) => { const newConds = [...ruleFormData.conditions]; newConds.splice(index, 1); setRuleFormData(prev => ({ ...prev, conditions: newConds })); };
    const updateRuleCondition = (index: number, key: keyof RuleCondition, val: string) => {
        const newConds = [...ruleFormData.conditions];
        const updated = { ...newConds[index], [key]: val };
        // Amounts and text have different comparisons: keep one that fits the field
        if (key === 'field') {
            const allowed = val === 'amount' ? ['exact', 'gt', 'lt'] : ['contains', 'exact', 'startswith', 'endswith'];
            if (!allowed.includes(updated.operator)) updated.operator = val === 'amount' ? 'exact' : 'contains';
        }
        newConds[index] = updated;
        setRuleFormData(prev => ({ ...prev, conditions: newConds }));
    };

    const handlePreviewMatches = async () => {
        try {
            const response = await api.post('/transactions/preview-rule/', { conditions: ruleFormData.conditions, logic_operator: ruleFormData.logic_operator });
            setMatches(response.data);
            setSelectedMatchIds(response.data.map((m: Match) => m.id));
            setPreviewing(true);
        } catch (err: any) {
            notify(err.response?.data?.error || 'The rule could not be previewed.');
        }
    };

    const submitFinalRule = async () => {
        try {
            // Only matches reviewed and ticked are changed (none until reviewed)
            const response = await api.post('/transactions/create-rule/', { ...ruleFormData, selected_ids: selectedMatchIds, apply_to_inbox: toInbox });
            onCreated({
                subcategory: ruleFormData.subcategory, clean_merchant_name: ruleFormData.clean_merchant_name,
                inbox_updated: Array.isArray(response.data?.inbox_updated) ? response.data.inbox_updated : [],
            });
        } catch (err: any) {
            notify(err.response?.data?.error || `Error: ${JSON.stringify(err.response?.data || err.message)}`);
        }
    };

    const toggleMatchSelection = (id: number) => setSelectedMatchIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);

    return (
        <>
            {/* --- RULE MODAL (STREAMLINED) --- */}
            {!previewing && (
                <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[60] p-4">
                    <div className="bg-gray-900 border border-purple-500/30 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in duration-200">
                        <div className="p-6 border-b border-gray-800 bg-purple-500/5 flex justify-between items-center">
                            <h2 className="text-xl font-bold text-white flex items-center">
                                <span className="bg-purple-500/20 p-2 rounded-lg mr-3">
                                    <PlusCircleIcon className="w-5 h-5 text-purple-400" />
                                </span>
                                Create Rule
                            </h2>
                            <div className="flex bg-gray-950 rounded-lg p-1 border border-gray-800">
                                <button onClick={() => setRuleFormData({...ruleFormData, logic_operator: 'AND'})} className={`px-3 py-1 rounded text-xs font-bold transition-colors ${ruleFormData.logic_operator === 'AND' ? 'bg-purple-600 text-white' : 'text-gray-500'}`}>AND</button>
                                <button onClick={() => setRuleFormData({...ruleFormData, logic_operator: 'OR'})} className={`px-3 py-1 rounded text-xs font-bold transition-colors ${ruleFormData.logic_operator === 'OR' ? 'bg-orange-600 text-white' : 'text-gray-500'}`}>OR</button>
                            </div>
                        </div>
                        <div className="p-6 space-y-5 text-left max-h-[60vh] overflow-y-auto">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="ruleName" className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2 block">Rule Name</label>
                                    <input id="ruleName" type="text" className="w-full bg-gray-950 border border-gray-800 p-2 rounded-lg text-white text-sm" value={ruleFormData.rule_name} onChange={e => setRuleFormData({ ...ruleFormData, rule_name: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="ruleSubcategory" className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2 block">Assign Category</label>
                                    <select id="ruleSubcategory" className="w-full bg-gray-950 border border-gray-800 p-2 rounded-lg text-white text-sm" value={ruleFormData.subcategory || ''} onChange={e => setRuleFormData({ ...ruleFormData, subcategory: Number(e.target.value) })}>
                                        <option value="">Select...</option>
                                        {categories.map(cat => (<optgroup key={cat.id} label={cat.name}>{cat.subcategories.map(sub => <option key={sub.id} value={sub.id}>{sub.name}</option>)}</optgroup>))}
                                    </select>
                                </div>
                            </div>
                            <div>
                                <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2 block">Conditions</span>
                                <div className="space-y-2">
                                    {ruleFormData.conditions.map((cond, index) => (
                                        <div key={index} className="flex gap-2 items-center">
                                            <select aria-label="Condition Field" value={cond.field} onChange={(e) => updateRuleCondition(index, 'field', e.target.value)} className="bg-gray-800 border-gray-700 text-white text-xs rounded p-2 w-1/4">
                                                <option value="name">Merchant</option>
                                                <option value="amount">Amount</option>
                                                <option value="personal_memo">Memo</option>
                                                <option value="account">Account Name</option>
                                            </select>
                                            <select aria-label="Condition Operator" value={cond.operator} onChange={(e) => updateRuleCondition(index, 'operator', e.target.value)} className="bg-gray-800 border-gray-700 text-white text-xs rounded p-2 w-1/4">
                                                {cond.field === 'amount' ? (<>
                                                    <option value="exact">Exactly</option>
                                                    <option value="gt">Over</option>
                                                    <option value="lt">Under</option>
                                                </>) : (<>
                                                    <option value="contains">Contains</option>
                                                    <option value="exact">Exact Match</option>
                                                    <option value="startswith">Starts With</option>
                                                    <option value="endswith">Ends With</option>
                                                </>)}
                                            </select>
                                            <input aria-label="Condition Value" type="text" value={cond.value} onChange={(e) => updateRuleCondition(index, 'value', e.target.value)} className="bg-gray-800 border-gray-700 text-white text-xs rounded p-2 flex-1" placeholder="Value..." />
                                            <button aria-label="Remove Condition" onClick={() => removeRuleCondition(index)} className="text-red-400 hover:text-red-300 p-1"><TrashIcon className="w-4 h-4" /></button>
                                        </div>
                                    ))}
                                    <button onClick={addRuleCondition} className="text-xs font-bold text-purple-400 hover:text-purple-300 flex items-center mt-2">
                                        <PlusCircleIcon className="w-4 h-4 mr-1" /> Add Condition
                                    </button>
                                </div>
                            </div>
                            <div>
                                <label htmlFor="ruleRename" className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2 block">Rename Merchant To (Optional)</label>
                                <input id="ruleRename" type="text" className="w-full bg-gray-950 border border-gray-800 p-2 rounded-lg text-green-400 font-bold text-sm" value={ruleFormData.clean_merchant_name} onChange={e => setRuleFormData({ ...ruleFormData, clean_merchant_name: e.target.value })} placeholder="Leave blank to keep original" />
                            </div>
                            <label className="flex items-start gap-2 text-sm text-gray-300 cursor-pointer">
                                <input type="checkbox" className="mt-0.5 rounded border-gray-700 bg-gray-800 text-purple-600 focus:ring-0"
                                    checked={toInbox} onChange={e => setToInbox(e.target.checked)} />
                                <span>Also apply to transactions waiting in the Import Inbox
                                    <span className="block text-xs text-gray-500">New ones only: not matches, or any you have already edited or split.</span>
                                </span>
                            </label>
                        </div>
                
                        <div className="p-6 bg-gray-950/50 flex justify-between items-center border-t border-gray-800">
                            <button onClick={onClose} className="text-gray-400 font-medium text-sm hover:text-white transition-colors">Cancel</button>
                            <div className="flex gap-3">
                                <button 
                                    onClick={submitFinalRule} 
                                    className="bg-gray-800 hover:bg-gray-700 px-4 py-2 rounded-lg text-gray-300 font-bold text-sm border border-gray-700 transition-all"
                                >
                                    Create Rule
                                </button>
                                <button 
                                    onClick={handlePreviewMatches} 
                                    className="bg-purple-600 hover:bg-purple-500 px-4 py-2 rounded-lg text-white font-bold text-sm shadow-lg transition-all"
                                >
                                    Apply to History
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
    
            {/* --- PREVIEW MODAL --- */}
            {previewing && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-xl flex items-center justify-center z-[70] p-4">
                    <div className="bg-gray-900 border border-blue-500/30 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-300">
                        <div className="p-8 border-b border-gray-800 flex justify-between items-center bg-blue-500/5 text-left">
                            <div><h2 className="text-2xl font-black text-white">Review Matches</h2><p className="text-gray-400 mt-1">Found {matches.length} transactions based on your conditions.</p></div>
                            <div className="text-right"><span className="text-[10px] font-black text-gray-500 uppercase block mb-1">Target Category</span><span className="bg-purple-500/20 text-purple-400 px-3 py-1 rounded-full text-xs font-bold border border-purple-500/30">{subcategories.find(s => s.id === ruleFormData.subcategory)?.name || 'Uncategorized'}</span></div>
                        </div>
                        <div className="flex-1 overflow-y-auto">
                            <table className="w-full text-sm text-left">
                                <thead className="text-[10px] uppercase bg-gray-950 text-gray-500 sticky top-0 z-10">
                                    <tr>
                                        <th className="p-6 w-10">
                                            <input aria-label="Select All Matches" type="checkbox" className="rounded border-gray-700 bg-gray-800 text-blue-600 focus:ring-0" checked={selectedMatchIds.length === matches.length && matches.length > 0} onChange={() => setSelectedMatchIds(selectedMatchIds.length === matches.length ? [] : matches.map(m => m.id))} />
                                        </th>
                                        <th className="p-4 font-black tracking-widest">Date</th>
                                        <th className="p-4 font-black tracking-widest">Account</th>
                                        <th className="p-4 font-black tracking-widest">Payee: now → after</th>
                                        <th className="p-4 font-black tracking-widest">Category: now → after</th>
                                        <th className="p-4 font-black tracking-widest text-right">Amount</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-800/50">
                                    {matches.map(m => (
                                        <tr key={m.id} className={`hover:bg-gray-800/30 transition-colors ${selectedMatchIds.includes(m.id) ? 'bg-blue-500/5' : ''}`}>
                                            <td className="p-6">
                                                <input aria-label={`Select transaction ${m.description}`} type="checkbox" className="rounded border-gray-700 bg-gray-800 text-blue-600 focus:ring-0" checked={selectedMatchIds.includes(m.id)} onChange={() => toggleMatchSelection(m.id)} />
                                            </td>
                                            <td className="p-4 font-mono text-gray-500 whitespace-nowrap">{m.date.split('T')[0]}</td>
                                            <td className="p-4 text-gray-400 text-xs">{m.account_name}</td>
                                            {(() => {
                                                // What the rule would change on this transaction, and what it is now
                                                const newPayee = ruleFormData.clean_merchant_name;
                                                const payeeChanges = !!newPayee && newPayee !== m.description;
                                                const newCategory = subcategories.find(sub => sub.id === ruleFormData.subcategory)?.name;
                                                const splitCount = m.splits?.length ?? 0;
                                                const currentCategory = m.linked_transaction ? 'Transfer'
                                                    : splitCount > 0 ? `Split (${splitCount})`
                                                    : m.subcategory_name || null;
                                                const categoryChanges = !!newCategory && newCategory !== m.subcategory_name;
                                                return (<>
                                                    <td className="p-4">
                                                        <div className="text-gray-300">{m.description}</div>
                                                        {payeeChanges
                                                            ? <div className="text-xs text-green-400 font-bold">→ {newPayee}</div>
                                                            : <div className="text-xs text-gray-600">no change</div>}
                                                    </td>
                                                    <td className="p-4">
                                                        <div className={currentCategory ? 'text-gray-300' : 'text-amber-300 font-bold'}>{currentCategory || 'Uncategorized'}</div>
                                                        {categoryChanges
                                                            ? <div className="text-xs text-green-400 font-bold">→ {newCategory}{splitCount > 0 && <span className="text-gray-500 font-normal"> (its split lines keep their own)</span>}</div>
                                                            : <div className="text-xs text-gray-600">no change</div>}
                                                    </td>
                                                    <td className={`p-4 text-right font-mono whitespace-nowrap ${Number(m.amount) < 0 ? 'text-gray-300' : 'text-green-400'}`}>{formatCurrency(Number(m.amount))}</td>
                                                </>);
                                            })()}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="p-8 bg-gray-950 flex justify-between items-center border-t border-gray-800">
                            <button onClick={() => setPreviewing(false)} className="text-gray-500 font-bold transition-colors">Go Back</button>
                            <div className="flex items-center gap-6">
                                <span className="text-sm text-gray-500 font-medium">{selectedMatchIds.length} items selected</span>
                                <button onClick={submitFinalRule} className="bg-blue-600 hover:bg-blue-500 px-10 py-4 rounded-xl text-white font-black shadow-xl shadow-blue-900/20 active:scale-95 transition-all">Apply Rule to Selection</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default RuleWizard;
