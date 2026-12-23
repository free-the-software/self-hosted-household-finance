#!/usr/bin/env bash
# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
# ==========================================================
# Run by the update helper's systemd service (scripts/update-helper.sh),
# not by hand, when the app has asked for an update: deletes the request,
# runs ./scripts/update.sh, and writes its progress (status.json) and log
# (update.log) into data/update/ for the app to show.
#
# The request's contents are never read or acted on: whatever asked, this
# only ever runs the usual update to the latest version.
#
# data/update/ is shared with the app's containers, so nothing there is
# trusted: every file is written under a new random name, created only if
# nothing has that name yet (so never through a link someone left there),
# then renamed into place, which replaces a link rather than following it.
# ==========================================================
set -uo pipefail
cd "$(dirname "$0")/.."
# No one is at the keyboard: git must fail, not wait for a password
export GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND='ssh -o BatchMode=yes'

env_value() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -1 | tr -d ' "'"'" || true; }
data_dir=$(env_value DATA_DIR)
data_dir=${data_dir:-./data}
UPDATE_DIR="$data_dir/update"
[ -d "$UPDATE_DIR" ] && [ ! -L "$UPDATE_DIR" ] || { echo "No update folder at $UPDATE_DIR (or it's a link): not updating." >&2; exit 1; }

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
fresh_name() { echo "$UPDATE_DIR/.$1.$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"; }
# Writes a whole file: created new (noclobber: fails if anything has the
# name), readable by the app, then renamed into place
write_file() {
    local name; name=$(fresh_name "$1")
    ( umask 022; set -C; printf '%s\n' "$2" > "$name" ) || return 1
    mv -f "$name" "$UPDATE_DIR/$1"
}
write_status() { write_file status.json "$1"; }

# Taken away first, so one request is one update
rm -f "$UPDATE_DIR/request"
started=$(now)
write_status "{\"state\": \"running\", \"started\": \"$started\"}"

# The log: opened once, new, and kept open while it's moved into place
log=$(fresh_name update.log)
set -C; umask 022
exec 3> "$log" || exit 1
set +C
mv -f "$log" "$UPDATE_DIR/update.log"

./scripts/update.sh >&3 2>&3
code=$?
exec 3>&-
state=$([ "$code" = 0 ] && echo done || echo failed)
write_status "{\"state\": \"$state\", \"started\": \"$started\", \"finished\": \"$(now)\", \"exit_code\": $code}"
exit "$code"
