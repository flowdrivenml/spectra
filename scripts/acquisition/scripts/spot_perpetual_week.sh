#!/bin/sh
# Usage: spot_perpetual_week.sh [show|check|map|download] [options]   (default: download)
exec "$(dirname -- "$0")/_run.sh" spot-perp --period 1w "$@"
