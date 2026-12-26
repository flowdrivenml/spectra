#!/bin/sh
# Shared by the launchers: _run.sh PRESET --period P [action] [options]
preset=$1
period=$3
shift 3
action=download
case ${1-} in
list | show | check | map | download)
    action=$1
    shift
    ;;
esac
exec python3 "$(dirname -- "$0")/../spectra_acquire.py" "$action" "$preset" --period "$period" "$@"
