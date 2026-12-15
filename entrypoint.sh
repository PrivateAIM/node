#!/bin/sh

#
# Copyright (c) 2026.
# Author Peter Placzek (tada5hi)
# For the full copyright and license information,
# view the LICENSE file that was distributed with this source code.
#

# One image for every app of the repository, the first argument selects the app:
#   messenger cli <command>   run a server-messenger command (default: start)
#   healthcheck               probe the running service (image HEALTHCHECK)

set -e

cd /usr/src/project

usage() {
    echo "Usage: messenger cli <command> | healthcheck" >&2
    exit 1
}

if [ "${1}" = "healthcheck" ]; then
    exec wget --proxy off -q --spider "http://127.0.0.1:${PORT:-3000}/healthz"
fi

case "${1}" in
    messenger) APP=server-messenger;;
    *) usage;;
esac

[ "${2}" = "cli" ] || usage
shift 2

# node directly, not through npm: the process receives SIGTERM itself and drains
cd "apps/${APP}"
exec node dist/cli/index.mjs "${@}"
