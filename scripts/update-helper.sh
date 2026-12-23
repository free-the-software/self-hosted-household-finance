#!/usr/bin/env bash
# Copyright (C) 2026 free-the-software
# SPDX-License-Identifier: AGPL-3.0-or-later
# This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
# ==========================================================
# The update helper: lets an admin start an update from the app
# (Settings → Storage, or the "new version" link in the menu).
#
#   ./scripts/update-helper.sh install   # set it up (asks for sudo once)
#   ./scripts/update-helper.sh status    # is it set up, and how did the last update go
#   ./scripts/update-helper.sh remove    # take it away again (updates go back to the command)
#
# How it works: the app has no control over Docker, and doesn't get any.
# When an admin asks for an update, the app only leaves a note ("request")
# in data/update/. A systemd service on this server notices the note,
# deletes it, and runs ./scripts/update.sh as you (the user who installed
# the helper), writing its progress and log back into data/update/ for the
# app to show. The note carries nothing the helper acts on: it can only
# ask for the usual update to the latest version, with its backup first.
#
# Run it as yourself (not with sudo): the update runs as whoever installs
# the helper, who must be able to run docker.
# ==========================================================
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }

NAME=save-more-money-update
UNIT_DIR=/etc/systemd/system
APP_DIR=$(pwd -P)

# The data folder, as docker-compose.yaml mounts it (DATA_DIR in .env, else ./data)
env_value() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -1 | tr -d ' "'"'" || true; }
data_dir=$(env_value DATA_DIR)
data_dir=${data_dir:-./data}
case "$data_dir" in /*) ;; *) data_dir="$APP_DIR/${data_dir#./}" ;; esac
UPDATE_DIR="$data_dir/update"

# Whether git can fetch with no login session: no SSH agent, no prompts
can_fetch_unattended() {
    env -u SSH_AUTH_SOCK GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND='ssh -o BatchMode=yes' \
        git ls-remote --quiet origin HEAD >/dev/null 2>&1
}

action=${1:-status}
case "$action" in
install)
    [ "$(id -u)" != 0 ] || fail "Run this as yourself, not with sudo: updates run as the user who installs the helper. It asks for sudo itself when it needs it."
    [ -f .env ] || fail "No .env here. Run this from the folder the app is installed in."
    docker info >/dev/null 2>&1 || fail "You can't run docker as $(id -un), so updates couldn't run as you either. (Add yourself to the docker group, sign in again, then run this again.)"
    command -v systemctl >/dev/null 2>&1 || fail "This server doesn't use systemd, so the helper can't be installed. Updates still work with ./scripts/update.sh."
    # The helper runs from systemd, with no login session: no SSH agent and
    # no one to type a passphrase. Fetching has to work without them
    if ! can_fetch_unattended; then
        remote=$(git remote get-url origin 2>/dev/null || echo '?')
        case "$remote" in
        git@*|ssh://*)
            fail "git fetches over SSH here ($remote), which needs your SSH key or agent, and the helper runs without them.
The repository is public, so fetching over HTTPS needs no key. Switch to it, then run this again:
    git remote set-url origin https://github.com/${remote#*github.com[:/]}" ;;
        *)
            fail "git can't fetch from $remote without someone at the keyboard, so updates from the app would fail. Check that 'git fetch' works, then run this again." ;;
        esac
    fi
        if [ -f "$UNIT_DIR/$NAME.service" ] && ! grep -q "WorkingDirectory=$APP_DIR\$" "$UNIT_DIR/$NAME.service"; then
        fail "An update helper is already installed for another copy of the app ($(sed -n 's/^WorkingDirectory=//p' "$UNIT_DIR/$NAME.service")). Remove it there first."
    fi

    say "Setting up the update folder"
    mkdir -p "$UPDATE_DIR"
    [ ! -L "$UPDATE_DIR" ] || fail "$UPDATE_DIR is a link, not a folder. Remove it, then run this again."
    # The app's containers run as user 1000: if that isn't you, they need to be
    # allowed to leave their note here too
    if [ "$(id -u)" != 1000 ]; then chmod 0777 "$UPDATE_DIR"; else chmod 0755 "$UPDATE_DIR"; fi
    rm -f "$UPDATE_DIR/request"

    say "Installing the helper (systemd asks for sudo)"
    tmp=$(mktemp -d)
    cat > "$tmp/$NAME.path" <<EOF
[Unit]
Description=Save More Money: watch for an update asked for in the app

[Path]
PathExists=$UPDATE_DIR/request
Unit=$NAME.service

[Install]
WantedBy=multi-user.target
EOF
    cat > "$tmp/$NAME.service" <<EOF
[Unit]
Description=Save More Money: run an update asked for in the app
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
User=$(id -un)
WorkingDirectory=$APP_DIR
ExecStart=$APP_DIR/scripts/run-update-request.sh
# A rebuild can take a while; one that hangs is stopped after two hours
TimeoutStartSec=2h
EOF
    sudo install -m 0644 "$tmp/$NAME.path" "$tmp/$NAME.service" "$UNIT_DIR/"
    rm -rf "$tmp"
    sudo systemctl daemon-reload
    sudo systemctl enable --now "$NAME.path"

    # Tells the app the helper is there, so it offers to update
    # (written new, never through a link someone left in the shared folder)
    rm -f "$UPDATE_DIR/helper.json"
    ( umask 022; set -C; printf '{"installed": "%s", "user": "%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(id -un)" > "$UPDATE_DIR/helper.json" )
    say "Done"
    echo "Admins can now start an update from the app: Settings → Storage, or the \"new version\" link in the menu."
    echo "Each update runs ./scripts/update.sh as $(id -un), with its backup first. Its log is in $UPDATE_DIR/update.log."
    ;;
remove)
    say "Removing the update helper"
    sudo systemctl disable --now "$NAME.path" 2>/dev/null || true
    sudo rm -f "$UNIT_DIR/$NAME.path" "$UNIT_DIR/$NAME.service"
    sudo systemctl daemon-reload
    rm -f "$UPDATE_DIR/helper.json" "$UPDATE_DIR/request"
    echo "Removed. The app goes back to showing the command to update with."
    ;;
status)
    if systemctl is-enabled --quiet "$NAME.path" 2>/dev/null; then
        echo "The update helper is installed and $(systemctl is-active "$NAME.path") (watching $UPDATE_DIR)."
    else
        echo "The update helper isn't installed. To install it: ./scripts/update-helper.sh install"
    fi
    can_fetch_unattended || echo "Warning: git can't fetch from origin without your SSH key or a prompt, so updates from the app will fail. (Over HTTPS it can: git remote set-url origin https://github.com/...)"
    if [ -f "$UPDATE_DIR/status.json" ]; then
        echo "Last update asked for in the app: $(cat "$UPDATE_DIR/status.json")"
    fi
    ;;
*)
    sed -n '6,22p' "$0"
    exit 1
    ;;
esac
