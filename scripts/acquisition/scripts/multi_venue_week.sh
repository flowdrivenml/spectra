#!/bin/sh
# Usage: multi_venue_week.sh [show|check|map|download] [options]   (default: download)
exec "$(dirname -- "$0")/_run.sh" cross --period 1w "$@"
