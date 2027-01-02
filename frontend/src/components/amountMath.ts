// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.

// Works out what's typed in an amount box: a plain amount ("-45.10",
// "$1,234.56") or a sum ("45.10+12.99", "3*4.50", "(20+5)/2", "100-15%").
// A small calculator of its own: it only understands numbers and
// + - * / % and brackets, and never runs what's typed as code.
//
// Percent works as on a handheld calculator: "100-15%" is 85 (15% off),
// "100+8%" is 108, "40*25%" is 10, and "15%" on its own is 0.15.
// × and x are read as *, ÷ as /, and − (a typographic minus) as -.

type Token = { kind: 'num'; value: number } | { kind: 'op'; value: string };

const tokenize = (text: string): Token[] | null => {
    const tokens: Token[] = [];
    const source = text.replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\$/g, '').replace(/\s+/g, '');
    let i = 0;
    while (i < source.length) {
        const char = source[i];
        if ('+-*/%()'.includes(char)) {
            tokens.push({ kind: 'op', value: char });
            i += 1;
            continue;
        }
        // A number: digits with an optional decimal point; commas between
        // digits are thousands separators ("1,234.56")
        const match = /^(\d{1,3}(,\d{3})+|\d*)(\.\d*)?/.exec(source.slice(i));
        if (!match || match[0] === '' || match[0] === '.') return null;
        const value = Number(match[0].replace(/,/g, ''));
        if (!Number.isFinite(value)) return null;
        tokens.push({ kind: 'num', value });
        i += match[0].length;
    }
    return tokens;
};

// value, and whether it was written as a percent (so + and - can take that
// percent of the running total, as a calculator does)
type Part = { value: number; percent: boolean };

const parse = (tokens: Token[]): number | null => {
    let pos = 0;
    const peek = () => tokens[pos];
    const isOp = (value: string) => peek()?.kind === 'op' && peek()!.value === value;

    const primary = (): Part | null => {
        if (isOp('(')) {
            pos += 1;
            const inner = expression();
            if (inner === null || !isOp(')')) return null;
            pos += 1;
            return { value: inner, percent: false };
        }
        const token = peek();
        if (token?.kind !== 'num') return null;
        pos += 1;
        if (isOp('%')) {
            pos += 1;
            return { value: token.value, percent: true };
        }
        return { value: token.value, percent: false };
    };

    const factor = (): Part | null => {
        if (isOp('-') || isOp('+')) {
            const negative = peek()!.value === '-';
            pos += 1;
            const inner = factor();
            return inner && { value: negative ? -inner.value : inner.value, percent: inner.percent };
        }
        return primary();
    };

    const term = (): Part | null => {
        let left: Part | null = factor();
        if (!left) return null;
        while (isOp('*') || isOp('/')) {
            const op = peek()!.value;
            pos += 1;
            const right = factor();
            if (!right) return null;
            const a: number = left.percent ? left.value / 100 : left.value;
            const b: number = right.percent ? right.value / 100 : right.value;
            if (op === '/' && b === 0) return null;
            left = { value: op === '*' ? a * b : a / b, percent: false };
        }
        return left;
    };

    const expression = (): number | null => {
        const first = term();
        if (!first) return null;
        let total = first.percent ? first.value / 100 : first.value;
        while (isOp('+') || isOp('-')) {
            const op = peek()!.value;
            pos += 1;
            const right = term();
            if (!right) return null;
            // "100-15%": 15% of what's there so far
            const amount = right.percent ? total * right.value / 100 : right.value;
            total = op === '+' ? total + amount : total - amount;
        }
        return total;
    };

    const result = expression();
    return result !== null && pos === tokens.length && Number.isFinite(result) ? result : null;
};

/** The amount typed, rounded to the cent; 0 for an empty box; null if it can't be worked out. */
export const evaluateAmount = (text: string): number | null => {
    if (text.trim() === '') return 0;
    const tokens = tokenize(text);
    if (!tokens || tokens.length === 0) return null;
    const result = parse(tokens);
    if (result === null) return null;
    // toPrecision first: 1.005 is stored as 1.00499..., which would round down
    const cents = Math.round(Number((result * 100).toPrecision(12))) / 100;
    return Object.is(cents, -0) ? 0 : cents;
};

/** Whether the text is a plain amount (or on its way to one), not a sum. */
export const isPlainAmount = (text: string) => /^\s*[-+−]?\s*\$?\s*[\d,]*\.?\d*\s*$/.test(text);
