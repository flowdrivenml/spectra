#!/bin/sh
# Usage: bybit_week.sh [show|check|map|download] [options]   (default: download)
exec "$(dirname -- "$0")/_run.sh" bybit --period 1w "$@"
