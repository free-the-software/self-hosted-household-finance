// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { useEffect, useRef, useState } from 'react';
import { ArrowPathIcon, XMarkIcon } from '@heroicons/react/24/outline';
import api from '../api';
import CommandBox from './CommandBox';

// A new release: its notes, and (admins) updating to it. Where the server's
// update helper is installed (scripts/update-helper.sh), "Update now" asks
// it to run scripts/update.sh and follows its progress here; otherwise the
// window shows the command to run on the server. The app itself never
// touches Docker (finance/system.py).

interface Run { state: 'requested' | 'unanswered' | 'running' | 'done' | 'failed'; started?: string; finished?: string; exit_code?: number; log: string; }
interface Update {
    current: string; command: string; latest?: string; newer?: boolean; version_known?: boolean; url?: string; notes?: string;
    helper?: boolean; run?: Run | null;
}
type Stage = 'notes' | 'confirm' | 'following';

const POLL_MS = 3000;

const UpdateWindow = ({ onClose }: { onClose: () => void }) => {
    const [update, setUpdate] = useState<Update | null>(null);
    const [stage, setStage] = useState<Stage>('notes');
    const [run, setRun] = useState<Run | null>(null);
    const [version, setVersion] = useState('');       // the version running now, as the server last said
    const [from, setFrom] = useState('');             // the version before the update
    const [reachable, setReachable] = useState(true); // false while the app restarts
    const [error, setError] = useState('');
    const logBox = useRef<HTMLPreElement>(null);

    useEffect(() => {
        // Asks GitHub afresh: the last check may be hours old
        api.get('/system/status/', { params: { fresh: 1 } }).then(res => {
            const found: Update | null = res.data.update;
            setUpdate(found);
            if (!found) return;
            setVersion(found.current); setFrom(found.current);
            // An update already under way: follow it
            if (found.run && ['requested', 'running'].includes(found.run.state)) { setRun(found.run); setStage('following'); }
        }).catch(() => setError('The release could not be checked.'));
    }, []);

    useEffect(() => {
        const close = (e: KeyboardEvent) => { if (e.key === 'Escape' && stage !== 'following') onClose(); };
        window.addEventListener('keydown', close);
        return () => window.removeEventListener('keydown', close);
    }, [onClose, stage]);

    // While following: ask how it's going every few seconds. The app goes
    // away for a while as it restarts; that's expected, so keep asking
    const finished = run && ['done', 'failed', 'unanswered'].includes(run.state);
    useEffect(() => {
        if (stage !== 'following' || finished) return;
        const timer = setInterval(() => {
            api.get('/system/update/')
                .then(res => { setRun(res.data.run); setVersion(res.data.current); setReachable(true); })
                .catch(() => setReachable(false));
        }, POLL_MS);
        return () => clearInterval(timer);
    }, [stage, finished]);

    useEffect(() => { logBox.current?.scrollTo({ top: logBox.current.scrollHeight }); }, [run?.log]);

    const start = () => {
        setError('');
        api.post('/system/update/')
            .then(res => { setRun(res.data.run); setStage('following'); })
            .catch(err => setError(err.response?.data?.error || 'The update could not be started.'));
    };

    const updated = run?.state === 'done' && version && version !== from;
    // update.sh found nothing to install (and nothing to rebuild)
    const nothingNew = run?.state === 'done' && /Already up to date\./.test(run.log) && !/needs rebuilding/.test(run.log);
    // Finished and rebuilt: the new pages need a reload, even where no version is recorded (a development copy)
    const reloadable = run?.state === 'done' && !nothingNew;
    const button = 'px-4 py-2 rounded-lg text-sm font-bold';
    const title = stage === 'following' ? 'Updating' : update?.newer ? `Version ${update.latest} is available` : 'Updates';

    return (
        <div className="fixed inset-0 z-[70] bg-black/70 flex items-end md:items-center justify-center md:p-4"
            onClick={() => { if (stage !== 'following' || finished) onClose(); }}>
            <div role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}
                className="bg-gray-900 border border-gray-800 w-full max-w-2xl rounded-t-2xl md:rounded-2xl shadow-2xl flex flex-col max-h-[90dvh] pb-[env(safe-area-inset-bottom)]">
                <div className="flex justify-between items-start gap-3 p-5 border-b border-gray-800">
                    <div>
                        <h2 className="text-lg font-bold text-white">{title}</h2>
                        {update && <p className="text-xs text-gray-400 mt-1">{from ? `You have version ${from}.` : "This copy's version isn't recorded (a development or hand-made build)."}</p>}
                    </div>
                    {(stage !== 'following' || finished) && (
                        <button onClick={onClose} aria-label="Close" className="text-gray-500 hover:text-white p-1"><XMarkIcon className="w-6 h-6" /></button>
                    )}
                </div>

                <div className="overflow-y-auto flex-1 p-5 space-y-4 text-sm">
                    {error && <p className="text-red-400" role="alert">{error}</p>}
                    {!update && !error && <p className="text-gray-500">Loading...</p>}

                    {update && stage === 'notes' && (<>
                        {update.newer ? (<>
                            {update.notes
                                ? <div className="text-gray-300 whitespace-pre-line text-xs bg-black/30 border border-gray-800 rounded-lg p-3 max-h-80 overflow-y-auto">{update.notes}</div>
                                : <p className="text-gray-400">This release has no notes.</p>}
                            {update.url && <a href={update.url} target="_blank" rel="noreferrer" className="text-xs text-blue-400 underline">The release on GitHub</a>}
                        </>) : update.latest && update.version_known === false
                            ? <p className="text-gray-400">The latest release is {update.latest}. This copy's version isn't recorded, so the app can't tell whether it has it.</p>
                            : <p className="text-gray-400">You're on the latest release{update.latest ? ` (${update.latest})` : ''}.</p>}
                        {update.newer && !update.helper && (
                            <div className="space-y-2">
                                <p className="text-xs font-bold text-gray-400 uppercase">To update, run this on the server</p>
                                <CommandBox command={update.command} />
                                <p className="text-xs text-gray-500">
                                    To update from here instead, install the update helper once, on the server: <code>./scripts/update-helper.sh install</code>
                                </p>
                            </div>
                        )}
                    </>)}

                    {update && stage === 'confirm' && (
                        <div className="space-y-3">
                            <p className="text-white font-bold">Update to version {update.latest} now?</p>
                            <ul className="list-disc pl-5 text-gray-300 space-y-1">
                                <li>The database is backed up first (it's listed in Settings → Backups).</li>
                                <li>The app is then updated and restarted. It's unavailable for a few minutes, for everyone using it.</li>
                                <li>If something goes wrong, the steps to go back are in the update's log.</li>
                            </ul>
                        </div>
                    )}

                    {stage === 'following' && (
                        <div className="space-y-3">
                            <p className={`flex items-center gap-2 font-bold ${run?.state === 'failed' || run?.state === 'unanswered' ? 'text-red-400' : run?.state === 'done' ? 'text-green-400' : 'text-white'}`} role="status">
                                {!finished && <ArrowPathIcon className="w-4 h-4 animate-spin" />}
                                {!run || run.state === 'requested' ? 'Waiting for the server to start the update...'
                                    : run.state === 'running' ? (reachable ? 'Updating: backing up, then rebuilding...' : 'The app is restarting...')
                                    : run.state === 'unanswered' ? "The server didn't start the update: its update helper isn't running."
                                    : run.state === 'failed' ? 'The update failed. The log is below.'
                                    : updated ? `Updated to version ${version}.`
                                    : nothingNew ? 'Already up to date: there was nothing new to install.'
                                    : version ? `The update finished, but the app still says version ${version}. Reload to check.`
                                    : 'The update finished. Reload the app to see it.'}
                            </p>
                            {run?.state === 'unanswered' && (
                                <p className="text-xs text-gray-400">On the server, <code>./scripts/update-helper.sh status</code> says why; or run the update there: <code>{update?.command}</code></p>
                            )}
                            {run?.log && (
                                <pre ref={logBox} className="text-[11px] leading-snug text-gray-300 bg-black/40 border border-gray-800 rounded-lg p-3 max-h-72 overflow-auto whitespace-pre-wrap">{run.log}</pre>
                            )}
                        </div>
                    )}
                </div>

                <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-800">
                    {stage === 'notes' && (<>
                        <button onClick={onClose} className={`${button} text-gray-400 hover:text-white`}>Not now</button>
                        {update?.newer && update.helper && (
                            <button onClick={() => setStage('confirm')} className={`${button} bg-blue-600 hover:bg-blue-500 text-white`}>Update now</button>
                        )}
                    </>)}
                    {stage === 'confirm' && (<>
                        <button onClick={() => setStage('notes')} className={`${button} text-gray-400 hover:text-white`}>Cancel</button>
                        <button onClick={start} className={`${button} bg-blue-600 hover:bg-blue-500 text-white`}>Yes, update</button>
                    </>)}
                    {stage === 'following' && finished && (
                        // The new version's pages need a reload to be seen
                        reloadable ? <button onClick={() => window.location.reload()} className={`${button} bg-blue-600 hover:bg-blue-500 text-white`}>Reload the app</button>
                            : <button onClick={onClose} className={`${button} text-gray-300 hover:text-white`}>Close</button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default UpdateWindow;
