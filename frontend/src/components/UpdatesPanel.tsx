// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { useEffect, useState } from 'react';
import api from '../api';
import CommandBox from './CommandBox';
import UpdateWindow from './UpdateWindow';

// Settings → Storage: the version, whether a newer release is out, and the
// command to update with, ready to paste on the server (finance/system.py).
// Where the server's update helper is installed, admins can update from here
// (UpdateWindow); the app itself never touches Docker.

export interface SystemStatus {
    disk: { known: boolean; low: boolean; free_gb?: number; total_gb?: number; message?: string };
    update: null | {
        enabled: boolean; current: string; command: string; in_folder: boolean;
        latest?: string; newer?: boolean; version_known?: boolean; url?: string; notes?: string; helper?: boolean;
    };
}

const UpdatesPanel = () => {
    const [status, setStatus] = useState<SystemStatus | null>(null);
    const [showUpdate, setShowUpdate] = useState(false);

    useEffect(() => {
        api.get('/system/status/').then(res => setStatus(res.data)).catch(() => undefined);
    }, []);

    if (!status) return null;
    const { disk, update } = status;

    return (
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-5 mb-6 space-y-4">
            <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                <p className="text-gray-400">Version: <span className="text-white font-mono">{update?.current || 'built from source'}</span></p>
                {disk.known && (
                    <p className={disk.low ? 'text-red-300' : 'text-gray-400'}>
                        Free disk: <span className="font-mono text-white">{disk.free_gb} GB</span> of {disk.total_gb} GB
                    </p>
                )}
            </div>

            {update && (
                <div className="space-y-3">
                    {update.newer ? (
                        <div className="bg-blue-900/20 border border-blue-500/40 rounded-lg p-3 text-sm space-y-2">
                            <p className="text-blue-200 font-bold">Version {update.latest} is available.</p>
                            <button type="button" onClick={() => setShowUpdate(true)}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white">
                                {update.helper ? "See what's new and update" : "See what's new"}
                            </button>
                        </div>
                    ) : update.latest && update.version_known === false ? (
                        <p className="text-sm text-gray-400">
                            The latest release is {update.latest}. This copy's version isn't recorded (a development or hand-made build), so the app can't tell whether it has it.
                        </p>
                    ) : update.latest ? (
                        <p className="text-sm text-gray-400">You're on the latest release ({update.latest}).</p>
                    ) : !update.enabled ? (
                        <p className="text-xs text-gray-500">Checking for new releases is off (System settings, below).</p>
                    ) : null}

                    <div>
                        <p className="text-xs font-bold text-gray-400 uppercase mb-1">{update.helper ? 'Or run this on the server' : 'To update, run this on the server'}</p>
                        <CommandBox command={update.command} />
                        <p className="text-xs text-gray-500 mt-1">
                            {!update.in_folder && 'From the folder the app is installed in. '}
                            It backs up the database first, then updates, restarts and tidies up. <code>--check</code> only says what's new.
                            {!update.helper && <> To update from the app instead, install the update helper once on the server: <code>./scripts/update-helper.sh install</code></>}
                        </p>
                    </div>
                </div>
            )}
            {showUpdate && <UpdateWindow onClose={() => setShowUpdate(false)} />}
        </div>
    );
};

export default UpdatesPanel;
