#!/bin/sh

# Move default directories to persist dir
[ ! -d "./persist/config" ] && mv ./_config ./persist/config
[ ! -d "./persist/data" ] && mv ./_data ./persist/data
[ ! -d "./persist/plugins" ] && mv ./_plugins ./persist/plugins

#region Environment variables' default values
export PORT=${PORT:-8080}
export SILLYTAVERN_DISCREET_LOGIN=${SILLYTAVERN_DISCREET_LOGIN:-false}
export SILLYTAVERN_LOG_LEVEL=${SILLYTAVERN_LOG_LEVEL:-3}
export SILLYTAVERN_ENABLE_IPV6=${SILLYTAVERN_ENABLE_IPV6:-false}
export SILLYTAVERN_PREFER_IPV6=${SILLYTAVERN_PREFER_IPV6:-false}
export SILLYTAVERN_GEMINI_API_VERSION="${SILLYTAVERN_GEMINI_API_VERSION:-v1beta}"
#endregion

envsubst < ./config.template.yaml > ./persist/config/config.yaml
# if [ ! -e "./persist/config/config.yaml" ]; then
#     echo "Config not found, copying from template"
#     envsubst < ./config.template.yaml > ./persist/config/config.yaml
# fi

node ./watch-persistent.mjs &
watcher_pid=$!
tini -- ./docker-entrypoint.sh &
app_pid=$!

stop_children() {
  kill "$watcher_pid" "$app_pid" 2>/dev/null || true
  wait "$watcher_pid" 2>/dev/null || true
  wait "$app_pid" 2>/dev/null || true
}

trap stop_children INT TERM

wait "$app_pid"
app_status=$?
kill "$watcher_pid" 2>/dev/null || true
wait "$watcher_pid" 2>/dev/null || true
exit "$app_status"
