#!/bin/sh
set -eu
mkdir -p "$HOME/.osm/skills" "$HOME/.osm/lessons"
cp -R /opt/osm/skills/. "$HOME/.osm/skills/"
cp -R /opt/osm/lessons/. "$HOME/.osm/lessons/"
exec /usr/local/bin/osm "$@"
