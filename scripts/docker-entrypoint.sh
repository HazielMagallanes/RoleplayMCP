#!/bin/sh
set -eu

node packages/core/dist/db/migrate.js
exec node packages/web/dist/index.js
