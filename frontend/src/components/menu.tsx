// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import {
    CreditCardIcon, ArrowDownTrayIcon, ChartBarIcon, ChartPieIcon, Cog6ToothIcon, HomeIcon, ScaleIcon,
} from '@heroicons/react/24/outline';
import type { ComponentType, SVGProps } from 'react';

// The pages in the menu, in the usual order. Each user can reorder them
// (Layout, saved in their profile); the first is where the app opens
// (StartPage). Settings stays at the bottom, so it can always be found.

export interface MenuItem { name: string; href: string; icon: ComponentType<SVGProps<SVGSVGElement>>; }

export const MENU: MenuItem[] = [
    { name: 'Dashboard', href: '/dashboard', icon: HomeIcon },
    { name: 'Budget to Actual', href: '/budget', icon: ChartBarIcon },
    { name: 'Reports', href: '/reports', icon: ChartPieIcon },
    { name: 'Accounts', href: '/accounts', icon: ScaleIcon },
    { name: 'Transactions', href: '/transactions', icon: CreditCardIcon },
    { name: 'Import Inbox', href: '/import', icon: ArrowDownTrayIcon },
    { name: 'Receipt Inbox', href: '/receipts', icon: ArrowDownTrayIcon },
];
// The phone's bottom tab bar: the pages used most on the go, with short names
// (More, beside them, opens the full menu)
export const PHONE_TABS = ['/dashboard', '/transactions', '/budget', '/accounts'].map(href => {
    const item = MENU.find(m => m.href === href)!;
    return { ...item, short: { '/budget': 'Budget' }[href] ?? item.name };
});
export const SETTINGS_ITEM: MenuItem = { name: 'Settings', href: '/settings', icon: Cog6ToothIcon };
// Where the app opens for someone who hasn't reordered the menu
export const DEFAULT_START = '/dashboard';

// The pages in a saved order: those it names first, then any it doesn't
// (added since it was saved) in their usual place at the end
// Pages that moved: an order saved before keeps them in their place
const MOVED: Record<string, string> = { '/net-worth': '/accounts' };

export const orderMenu = (saved: string[] = []): MenuItem[] => {
    const known = saved.map(href => MENU.find(item => item.href === (MOVED[href] ?? href))).filter((item): item is MenuItem => !!item);
    return [...known, ...MENU.filter(item => !known.includes(item))];
};
