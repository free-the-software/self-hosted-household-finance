// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { PlusCircleIcon, TrashIcon } from '@heroicons/react/24/outline';

// A rule's conditions, in groups (finance/rules.py). Each group joins its
// conditions with AND or OR, and the rule joins its groups with AND or OR:
//   Group 1 (AND): Merchant contains AMAZON
//   Group 2 (OR):  Amount under 20 / Memo contains PRIME
// A rule with one group is saved the way rules always were (a plain list),
// so older rules and simple ones look and work the same.

export interface RuleCondition { field: string; operator: string; value: string; }
export interface RuleGroup { logic: 'AND' | 'OR'; conditions: RuleCondition[]; }
// As stored: plain conditions, groups, or both
export type RuleItem = RuleCondition | RuleGroup;
export type Logic = 'AND' | 'OR';

const isGroup = (item: RuleItem): item is RuleGroup => Array.isArray((item as RuleGroup).conditions);
const asLogic = (value: unknown): Logic => (value === 'OR' ? 'OR' : 'AND');
export const blankCondition = (): RuleCondition => ({ field: 'name', operator: 'contains', value: '' });

// Stored form → groups to edit: a plain list is one group
export const toGroups = (items: RuleItem[] | undefined, logic: unknown): { logic: Logic; groups: RuleGroup[] } => {
    const list = items || [];
    if (!list.some(isGroup)) return { logic: 'AND', groups: [{ logic: asLogic(logic), conditions: list as RuleCondition[] }] };
    return {
        logic: asLogic(logic),
        groups: list.map(item => (isGroup(item) ? { logic: asLogic(item.logic), conditions: item.conditions } : { logic: 'AND' as Logic, conditions: [item] })),
    };
};

// Groups → stored form: one group is a plain list with its own AND/OR
export const fromGroups = (logic: Logic, groups: RuleGroup[]): { conditions: RuleItem[]; logic_operator: Logic } => {
    const kept = groups.filter(group => group.conditions.length);
    if (kept.length <= 1) return { conditions: kept[0]?.conditions || [], logic_operator: kept[0]?.logic || 'AND' };
    return {
        conditions: kept.map(group => (group.conditions.length === 1 ? group.conditions[0] : { logic: group.logic, conditions: group.conditions })),
        logic_operator: logic,
    };
};

const FIELD_LABELS: Record<string, string> = { name: 'Merchant', description: 'Merchant', amount: 'Amount', personal_memo: 'Memo', account: 'Account' };
const OPERATOR_LABELS: Record<string, string> = { contains: 'contains', exact: 'is', startswith: 'starts with', endswith: 'ends with', gt: 'over', lt: 'under' };
const describeOne = (cond: RuleCondition) =>
    `${FIELD_LABELS[cond.field] || cond.field} ${OPERATOR_LABELS[cond.operator] || cond.operator} ${cond.field === 'amount' ? `$${cond.value}` : `"${cond.value}"`}`;

// In words: Merchant contains "AMAZON" AND (Amount under $20 OR Memo contains "PRIME")
export const describeConditions = (items: RuleItem[] | undefined, logic: unknown) => {
    const list = items || [];
    return list.map(item => {
        if (!isGroup(item)) return describeOne(item);
        const inner = item.conditions.map(describeOne).join(` ${asLogic(item.logic)} `);
        return list.length > 1 && item.conditions.length > 1 ? `(${inner})` : inner;
    }).join(` ${asLogic(logic)} `);
};

// AND / OR, as the rule windows have always shown it
const LogicToggle = ({ value, onChange, label }: { value: Logic; onChange: (logic: Logic) => void; label: string }) => (
    <div className="flex bg-gray-950 rounded-lg p-1 border border-gray-700 shrink-0" role="group" aria-label={label}>
        <button type="button" onClick={() => onChange('AND')} aria-pressed={value === 'AND'}
            className={`px-3 py-1 rounded text-xs font-bold transition-colors ${value === 'AND' ? 'bg-blue-600 text-white' : 'text-gray-500'}`}>AND</button>
        <button type="button" onClick={() => onChange('OR')} aria-pressed={value === 'OR'}
            className={`px-3 py-1 rounded text-xs font-bold transition-colors ${value === 'OR' ? 'bg-orange-600 text-white' : 'text-gray-500'}`}>OR</button>
    </div>
);

const box = 'bg-gray-800 border border-gray-700 text-white text-sm rounded-lg p-2';

const RuleConditions = ({ logic, groups, onChange }: {
    logic: Logic; groups: RuleGroup[]; onChange: (logic: Logic, groups: RuleGroup[]) => void;
}) => {
    const several = groups.length > 1;
    const setGroup = (index: number, group: RuleGroup) => onChange(logic, groups.map((g, i) => (i === index ? group : g)));
    const setCondition = (gi: number, ci: number, key: keyof RuleCondition, value: string) => {
        const group = groups[gi];
        const updated = { ...group.conditions[ci], [key]: value };
        // Amounts and text have different comparisons: keep one that fits the field
        if (key === 'field') {
            const allowed = value === 'amount' ? ['exact', 'gt', 'lt'] : ['contains', 'exact', 'startswith', 'endswith'];
            if (!allowed.includes(updated.operator)) updated.operator = value === 'amount' ? 'exact' : 'contains';
        }
        setGroup(gi, { ...group, conditions: group.conditions.map((c, i) => (i === ci ? updated : c)) });
    };
    const removeCondition = (gi: number, ci: number) => {
        const left = groups[gi].conditions.filter((_c, i) => i !== ci);
        // A group left empty goes, unless it's the only one
        if (!left.length && several) onChange(logic, groups.filter((_g, i) => i !== gi));
        else setGroup(gi, { ...groups[gi], conditions: left });
    };

    return (
        <div className="space-y-3">
            {several && (
                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="text-sm text-gray-300">
                        Match {logic === 'AND' ? <b>all</b> : <b>any</b>} of these groups
                    </span>
                    <LogicToggle value={logic} onChange={value => onChange(value, groups)} label="How the groups are joined" />
                </div>
            )}
            {groups.map((group, gi) => (
                <div key={gi} className={several ? 'rounded-xl border border-gray-700 bg-gray-800/40 p-3 space-y-2' : 'space-y-2'}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-bold uppercase tracking-widest text-gray-500">
                            {several ? `Group ${gi + 1}` : 'Conditions'}
                            <span className="normal-case tracking-normal font-normal ml-2">
                                {group.conditions.length > 1 ? (group.logic === 'AND' ? 'all must match' : 'any one matches') : ''}
                            </span>
                        </span>
                        <div className="flex items-center gap-2">
                            <LogicToggle value={group.logic} onChange={value => setGroup(gi, { ...group, logic: value })}
                                label={several ? `How group ${gi + 1}'s conditions are joined` : 'How the conditions are joined'} />
                            {several && (
                                <button type="button" onClick={() => onChange(logic, groups.filter((_g, i) => i !== gi))}
                                    aria-label={`Remove group ${gi + 1}`} className="text-gray-500 hover:text-red-400 p-1">
                                    <TrashIcon className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                    </div>
                    {group.conditions.map((cond, ci) => (
                        // On a phone: field and comparison on one line, the value on the next
                        <div key={ci} className="flex flex-wrap sm:flex-nowrap gap-2 items-center">
                            <select aria-label="Condition Field" value={cond.field} onChange={e => setCondition(gi, ci, 'field', e.target.value)}
                                className={`${box} flex-1 sm:flex-none sm:w-32`}>
                                <option value="name">Merchant</option>
                                <option value="amount">Amount</option>
                                <option value="personal_memo">Memo</option>
                                <option value="account">Account Name</option>
                            </select>
                            <select aria-label="Condition Operator" value={cond.operator} onChange={e => setCondition(gi, ci, 'operator', e.target.value)}
                                className={`${box} flex-1 sm:flex-none sm:w-36`}>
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
                            <div className="flex gap-2 items-center w-full sm:w-auto sm:flex-1 min-w-0">
                                <input aria-label="Condition Value" type="text" placeholder="Value..." value={cond.value}
                                    onChange={e => setCondition(gi, ci, 'value', e.target.value)} className={`${box} flex-1 min-w-0`} />
                                <button type="button" aria-label="Remove Condition" onClick={() => removeCondition(gi, ci)}
                                    className="text-red-400 hover:text-red-300 p-1"><TrashIcon className="w-4 h-4" /></button>
                            </div>
                        </div>
                    ))}
                    <button type="button" onClick={() => setGroup(gi, { ...group, conditions: [...group.conditions, blankCondition()] })}
                        className="text-xs font-bold text-blue-400 hover:text-blue-300 flex items-center">
                        <PlusCircleIcon className="w-4 h-4 mr-1" /> Add Condition
                    </button>
                </div>
            ))}
            <button type="button" onClick={() => onChange(logic, [...groups, { logic: 'OR', conditions: [blankCondition()] }])}
                className="text-xs font-bold text-purple-400 hover:text-purple-300 flex items-center">
                <PlusCircleIcon className="w-4 h-4 mr-1" /> Add Group
            </button>
        </div>
    );
};

export default RuleConditions;
