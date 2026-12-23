# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
"""
The server itself: free disk space, and whether a newer release is out.

Disk: a warning shows on every page when the disk holding the app's data
(DISK_CHECK_PATH, /data in the containers) has less than DISK_WARN_GB free,
long before an update, a backup or an import fails for lack of space.

Settings an admin can change (SystemSettings: update checks, the disk
warning, idle sign-out, upload size) take effect at once; each falls back
to its default from .env or the app. They are remembered for a minute
(every request checks the idle limit) and forgotten as soon as they're
saved.

Updates: every six hours the latest release of UPDATE_CHECK_REPO is fetched from
GitHub and compared with APP_VERSION. The app never updates itself, and has
no control over Docker: an update is scripts/update.sh, run on the server.
Either an admin runs it there (the app shows the command), or, where the
server's update helper is installed (scripts/update-helper.sh), an admin
asks for it here: the app leaves a note in UPDATE_DIR, and the helper, a
systemd service on the server, runs update.sh as the user who installed it
and writes back its progress and log. The note carries nothing the helper
acts on: it can only ask for the usual update to the latest version.
"""
import json
import os
import re
import shutil
from datetime import datetime, timedelta, timezone

import requests
from django.conf import settings
from django.core.cache import cache
from django.db import DatabaseError

GB = 1024 ** 3
SETTINGS_CACHE_KEY = 'system-settings'
SETTINGS_CACHE_SECONDS = 60
# What each can be set to in Settings
LIMITS = {'disk_warn_gb': (0, 1000), 'idle_minutes': (0, 24 * 60), 'upload_max_mb': (1, 100)}


def defaults():
    """Each setting's value when it isn't set in the app."""
    return {
        'update_checks': True,
        'disk_warn_gb': settings.DISK_WARN_GB,
        'idle_minutes': settings.SESSION_IDLE_MINUTES,
        'upload_max_mb': settings.UPLOAD_MAX_MB,
    }


def _saved():
    """The values set in the app (None where not set), remembered for a minute."""
    saved = cache.get(SETTINGS_CACHE_KEY)
    if saved is None:
        from .models import SystemSettings
        try:
            row = SystemSettings.objects.filter(pk=1).values(*defaults()).first() or {}
        except DatabaseError:
            # The table isn't there yet (new code, database not updated): the
            # defaults, rather than every request failing; not remembered
            return {key: None for key in defaults()}
        saved = {key: row.get(key) for key in defaults()}
        cache.set(SETTINGS_CACHE_KEY, saved, SETTINGS_CACHE_SECONDS)
    return saved


def current():
    """Each setting as it applies now: set in the app, or its default."""
    return {key: value if value is not None else defaults()[key] for key, value in _saved().items()}


def save(values, user=None):
    """Sets the given settings (None restores a default) and applies them at once."""
    from .models import SystemSettings
    row = SystemSettings.load()
    for key, value in values.items():
        setattr(row, key, value)
    row.updated_by = user
    row.save()
    cache.delete(SETTINGS_CACHE_KEY)


def forget_settings():
    """For tests: drop what's remembered."""
    cache.delete(SETTINGS_CACHE_KEY)
UPDATE_CACHE_KEY = 'latest-release'
CHECK_EVERY_SECONDS = 6 * 60 * 60
RETRY_AFTER_SECONDS = 60 * 60            # after GitHub couldn't be reached


def disk_status():
    try:
        usage = shutil.disk_usage(settings.DISK_CHECK_PATH)
    except OSError:
        return {'known': False, 'low': False}
    free_gb = usage.free / GB
    low = free_gb < current()['disk_warn_gb']
    return {
        'known': True,
        'free_gb': round(free_gb, 1),
        'total_gb': round(usage.total / GB, 1),
        'low': low,
        'message': (f'The server has {free_gb:.1f} GB of disk space left. Updates, backups and imports need room: '
                    'free some up on the server.') if low else '',
    }


def version_tuple(text):
    """'v1.4.0', '1.4.0-3-gabc123' -> (1, 4, 0); None if there's no version in it."""
    found = re.match(r'v?(\d+)\.(\d+)(?:\.(\d+))?', (text or '').strip())
    return tuple(int(part or 0) for part in found.groups()) if found else None


def latest_release(fresh=False):
    """
    The newest release on GitHub, remembered for six hours (or asked for
    afresh: an admin opening the update window); None if unknown or off.
    """
    if not settings.UPDATE_CHECK_REPO or not current()['update_checks']:
        return None
    known = None if fresh else cache.get(UPDATE_CACHE_KEY)
    if known is not None:
        return known or None
    try:
        response = requests.get(f'https://api.github.com/repos/{settings.UPDATE_CHECK_REPO}/releases/latest',
                                headers={'Accept': 'application/vnd.github+json'}, timeout=5)
        response.raise_for_status()
        data = response.json()
        release = {'version': (data.get('tag_name') or '').lstrip('v'), 'url': data.get('html_url', ''),
                   'notes': (data.get('body') or '')[:2000], 'published': data.get('published_at')}
        cache.set(UPDATE_CACHE_KEY, release, CHECK_EVERY_SECONDS)
        return release
    except (requests.RequestException, ValueError):
        cache.set(UPDATE_CACHE_KEY, {}, RETRY_AFTER_SECONDS)
        return None


def host_command(script):
    """A command to paste on the server: one of the app's scripts, run from its folder."""
    folder = settings.INSTALL_DIR
    return f'cd {folder} && ./scripts/{script}' if folder else f'./scripts/{script}'


def update_command():
    return host_command('update.sh')


# The files the app and the update helper share, in UPDATE_DIR
HELPER_FILE = 'helper.json'      # written by update-helper.sh install: the helper is there
REQUEST_FILE = 'request'         # written here: please update; the helper deletes it on starting
STATUS_FILE = 'status.json'      # written by the helper: running, done or failed
LOG_FILE = 'update.log'          # update.sh's output
LOG_LINES = 80
# A run said to be still going after this long has died with the server
STALE_AFTER = timedelta(hours=3)
# A request the helper hasn't picked up in this long never will be (it isn't running)
UNANSWERED_AFTER = timedelta(minutes=5)


def _update_path(name):
    return os.path.join(settings.UPDATE_DIR, name)


def _read_json(name):
    try:
        with open(_update_path(name), encoding='utf-8') as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def helper_installed():
    return os.path.isfile(_update_path(HELPER_FILE))


def _when(text):
    try:
        moment = datetime.fromisoformat(str(text).replace('Z', '+00:00'))
        return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def update_run():
    """
    The latest update asked for from the app: {'state': 'requested',
    'unanswered' (the helper didn't pick it up), 'running', 'done' or
    'failed', 'started', 'finished', 'log': last lines}, or None if there's
    been none.
    """
    status = _read_json(STATUS_FILE)
    try:
        asked = datetime.fromtimestamp(os.path.getmtime(_update_path(REQUEST_FILE)), timezone.utc)
    except OSError:
        asked = None
    if not status and asked is None:
        return None
    state = status.get('state')
    if asked is not None and state != 'running':
        state = 'unanswered' if datetime.now(timezone.utc) - asked > UNANSWERED_AFTER else 'requested'
    elif state == 'running':
        started = _when(status.get('started'))
        if started and datetime.now(timezone.utc) - started > STALE_AFTER:
            state = 'failed'
    try:
        with open(_update_path(LOG_FILE), encoding='utf-8', errors='replace') as handle:
            log = ''.join(handle.readlines()[-LOG_LINES:])
    except OSError:
        log = ''
    # update.sh writes bold and red for a terminal: those codes are noise here
    log = re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', log)
    return {'state': state if state in ('requested', 'unanswered', 'running', 'done', 'failed') else 'failed',
            'started': status.get('started'), 'finished': status.get('finished'),
            'exit_code': status.get('exit_code'), 'log': log}


class UpdateRefused(Exception):
    """Why an update can't be asked for now, in words for the admin."""


def request_update(user):
    """Asks the server's update helper to run update.sh."""
    if not helper_installed():
        raise UpdateRefused("The server's update helper isn't installed, so the update has to be run on the server.")
    run = update_run()
    if run and run['state'] in ('requested', 'running'):
        raise UpdateRefused('An update is already under way.')
    note = {'requested_by': user.get_username(), 'requested_at': datetime.now(timezone.utc).isoformat()}
    path = _update_path(REQUEST_FILE)
    try:
        # Written whole, then put in place, so the helper never sees half a note
        with open(path + '.tmp', 'w', encoding='utf-8') as handle:
            json.dump(note, handle)
        os.replace(path + '.tmp', path)
    except OSError:
        raise UpdateRefused("The update couldn't be asked for: the app can't write to its update folder on the server.")


def update_status(fresh=False):
    running = settings.APP_VERSION
    status = {'enabled': bool(settings.UPDATE_CHECK_REPO) and current()['update_checks'],
              'repo': settings.UPDATE_CHECK_REPO, 'current': running, 'command': update_command(),
              'in_folder': bool(settings.INSTALL_DIR),
              # Whether the app can start the update itself (scripts/update-helper.sh)
              'helper': helper_installed(), 'run': update_run()}
    release = latest_release(fresh)
    if release:
        mine, theirs = version_tuple(running), version_tuple(release['version'])
        status.update(latest=release['version'], url=release['url'], notes=release['notes'],
                      # Without a recorded version (a development copy, or one built by hand)
                      # there's nothing to compare with: never claimed to be newer
                      version_known=mine is not None, newer=bool(theirs and mine and theirs > mine))
    return status
