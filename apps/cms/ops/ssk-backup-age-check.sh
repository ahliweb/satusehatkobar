#!/usr/bin/env bash
# Satu Sehat Kobar: how old is the last GOOD database backup? (issue S1/25)
#
# The signal is "age of the last successful backup, alert past 26 hours" of
# docs/ssk/system-design.md section 9. It cannot be read from the database or from
# inside the jobs container: the backup runs on the host, so this is a host script,
# next to the backup script it reads.
#
# WHAT "GOOD" MEANS HERE
#
# `ops/backup-awcms.sh` touches `${DEST}/.last-object-count` ONLY after the dump passed
# every one of its checks (size, restorable archive, object count within sight of the
# previous one) and was moved into place. A failed or refused run leaves the marker
# alone, so the modification time of that file is the time of the last good backup. A
# dump file's own time would also count a run that was later refused.
#
# WHAT IT DOES NOT SAY
#
# It does not say the copy reached the off-host store, and it does not say a restore was
# ever tried. Both are separate owner steps (docs/ssk/penerapan.md step 9, and the
# restore drill of docs/ssk/runbook-operasi.md).
#
# ALERTING
#
# This script sends nothing by itself and no channel or recipient is configured in the
# repository. Like `ops/synthetic-check.sh` it sources an operator-supplied library when
# `AWCMS_NOTIFY_LIB` names one that defines `notify_telegram`; without it the verdict is
# only logged and returned as the exit code. The first failure alerts, repeats stay
# quiet, and the recovery alerts once (state kept in `SSK_BACKUP_AGE_STATE`).
#
# Environment (all optional):
#   AWCMS_BACKUP_DEST          the backup folder, the same variable the backup script reads
#   SSK_BACKUP_MAX_AGE_HOURS   the limit; 26 is the value of the system design
#   SSK_BACKUP_AGE_STATE       the state file; default: next to the backup folder
#   AWCMS_NOTIFY_LIB           a script that defines notify_telegram
#
# Exit codes: 0 the backup is fresh, 1 it is stale, missing or the check is misconfigured.
set -uo pipefail

DEST="${AWCMS_BACKUP_DEST:-${HOME}/backups/awcms}"
MAX_HOURS="${SSK_BACKUP_MAX_AGE_HOURS:-26}"
MARKER="${DEST}/.last-object-count"
STATE="${SSK_BACKUP_AGE_STATE:-${DEST}/.ssk-backup-age-state}"

NOTIFY_LIB="${AWCMS_NOTIFY_LIB:-}"
if [ -n "$NOTIFY_LIB" ] && [ -r "$NOTIFY_LIB" ]; then
  # shellcheck source=/dev/null
  . "$NOTIFY_LIB"
else
  notify_telegram() { return 1; }
fi

log() { echo "$(date -Is) ssk-backup-age: $*"; }

verdict() {
  # $1 = failing|passing, $2 = message
  local previous=""
  [ -f "$STATE" ] && previous=$(cat "$STATE")

  if [ "$1" = "failing" ]; then
    log "FAIL $2"
    if [ "$previous" != "failing" ]; then
      notify_telegram "SSK backup is stale" "$2" || log "notification failed (log remains the record)"
    fi
    echo "failing" > "$STATE" 2>/dev/null || log "cannot write the state file ${STATE}"
    exit 1
  fi

  log "ok   $2"
  if [ "$previous" = "failing" ]; then
    notify_telegram "SSK backup recovered" "$2" || log "notification failed (log remains the record)"
  fi
  echo "passing" > "$STATE" 2>/dev/null || log "cannot write the state file ${STATE}"
  exit 0
}

case "$MAX_HOURS" in
  '' | *[!0-9]* | 0)
    log "FAIL SSK_BACKUP_MAX_AGE_HOURS must be a whole number of hours above zero"
    exit 1
    ;;
esac

if [ ! -f "$MARKER" ]; then
  verdict failing "no good backup is recorded: ${MARKER} does not exist"
fi

MODIFIED=$(stat -c %Y "$MARKER" 2>/dev/null || echo "")
case "$MODIFIED" in
  '' | *[!0-9]*) verdict failing "the backup marker ${MARKER} cannot be read" ;;
esac

NOW=$(date +%s)
AGE_SECONDS=$((NOW - MODIFIED))
[ "$AGE_SECONDS" -ge 0 ] || AGE_SECONDS=0
LIMIT_SECONDS=$((MAX_HOURS * 3600))
AGE_HOURS=$((AGE_SECONDS / 3600))

if [ "$AGE_SECONDS" -gt "$LIMIT_SECONDS" ]; then
  verdict failing "the last good backup is ${AGE_HOURS} hours old, past the limit of ${MAX_HOURS}"
fi

verdict passing "the last good backup is ${AGE_HOURS} hours old, within the limit of ${MAX_HOURS}"
