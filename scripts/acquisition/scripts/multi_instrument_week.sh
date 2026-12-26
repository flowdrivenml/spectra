#!/bin/sh
# Usage: multi_instrument_week.sh [show|check|map|download] [options]   (default: download)
exec "$(dirname -- "$0")/_run.sh" basket --period 1w "$@"
