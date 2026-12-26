#!/bin/sh
# Usage: bybit_three_months.sh [show|check|map|download] [options]   (default: download)
exec "$(dirname -- "$0")/_run.sh" bybit --period 3m "$@"
