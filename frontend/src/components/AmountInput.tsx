// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { useState } from 'react';
import { evaluateAmount, isPlainAmount } from './amountMath';

// An amount box that also takes a sum: type "45.10+12.99" and press Enter
// or move on, and it becomes 58.09 (see amountMath.ts for what it accepts).
// A plain amount counts as it's typed, as before. A sum is worked out on
// Enter or on leaving the box; one that can't be is shown in red, and
// reported as NaN so the form won't save it.
// On phones it brings up the number keypad, which has no + or -: sums are
// typed on a computer, and the ± button beside the box flips the sign.

interface Props {
    value: number;
    onChange: (value: number) => void;
    id?: string;
    ariaLabel?: string;
    className?: string;
    placeholder?: string;
    // Show an empty box, not "0", for zero
    blankZero?: boolean;
}

const AmountInput = ({ value, onChange, id, ariaLabel, className = '', placeholder, blankZero = false }: Props) => {
    // What's typed while the box is being edited; null shows the value itself
    const [draft, setDraft] = useState<string | null>(null);
    const [invalid, setInvalid] = useState(false);

    const shown = draft ?? (Number.isFinite(value) && !(blankZero && value === 0) ? String(value) : '');

    const commit = () => {
        if (draft === null) return;
        // A plain amount left half-typed (a lone "-" or "$") counts as 0, as before
        const result = evaluateAmount(draft) ?? (isPlainAmount(draft) ? 0 : null);
        if (result === null) {
            setInvalid(true);
            onChange(Number.NaN);
            return;
        }
        setInvalid(false);
        setDraft(null);
        onChange(result);
    };

    return (
        <input
            id={id}
            aria-label={ariaLabel}
            aria-invalid={invalid || undefined}
            title={invalid ? "Can't work that out: check the sum" : 'Type an amount, or a sum such as 45.10+12.99'}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={shown}
            placeholder={placeholder}
            onChange={e => {
                const text = e.target.value;
                setDraft(text);
                setInvalid(false);
                // A plain amount counts at once (so totals and "Money out"
                // keep up as you type); a lone "-" or "4." counts as 0 for now
                if (isPlainAmount(text)) onChange(evaluateAmount(text) ?? 0);
            }}
            onKeyDown={e => {
                if (e.key === 'Enter' && draft !== null && !isPlainAmount(draft)) {
                    e.preventDefault();
                    commit();
                }
            }}
            onBlur={commit}
            className={`${className} ${invalid ? 'ring-2 ring-red-500 border-red-500' : ''}`}
        />
    );
};

export default AmountInput;
