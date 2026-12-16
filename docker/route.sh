# Provider route selection, sourced by entrypoint.sh (and by the tests).
# select_route <settings file> <generic template>
#
# Only our baked template (the __CI_MANAGED__ marker) is rewritten; a
# job-mounted settings file passes through untouched. Routes:
#   unset/default  deepseek is the baked default (DEEPSEEK_API_KEY); setting
#                  REVIEW_LLM_API_KEY overlays the bring-your-own
#                  OpenAI-compatible route (REVIEW_LLM_BASE_URL/MODEL/API).
#   project        written by the resolve job for a project with its own
#                  provider: the key comes from that project's review/<id>
#                  scope and must match REVIEW_ROUTE_KEY_SHA; the base URL,
#                  API and model come from the resolve job
#                  (REVIEW_ROUTE_BASE_URL/API/MODEL), never from an inherited
#                  value; the REVIEW_MODEL_PROVIDER/REVIEW_MODEL pin is dropped.
#   unconfigured   the project requires its own key and has none: return 3,
#                  the caller exits without a review.
route_fail() {
  echo "[review] $1" >&2
  return 1
}

select_route() {
  settings="$1"
  generic="$2"
  # Not reviewing is decided before anything else: a job-mounted settings
  # file must not turn an unconfigured project into a review on another key.
  if [ "${REVIEW_ROUTE:-}" = unconfigured ]; then
    echo "[review] this project requires its own provider key and has none; not reviewing"
    return 3
  fi
  grep -q __CI_MANAGED__ "$settings" 2>/dev/null || { echo "[review] route: job-mounted settings file" >&2; return 0; }
  case "${REVIEW_ROUTE:-}" in
    ''|default) ;;
    project)
      [ -n "${REVIEW_LLM_API_KEY:-}" ] || { route_fail "REVIEW_LLM_API_KEY is required for the project route"; return 1; }
      [ -n "${REVIEW_ROUTE_MODEL:-}" ] || { route_fail "REVIEW_ROUTE_MODEL is required for the project route"; return 1; }
      [ -n "${REVIEW_ROUTE_KEY_SHA:-}" ] || { route_fail "REVIEW_ROUTE_KEY_SHA is required for the project route"; return 1; }
      [ -n "${REVIEW_ROUTE_BASE_URL:-}" ] || { route_fail "REVIEW_ROUTE_BASE_URL is required for the project route"; return 1; }
      # The key must be the one resolve saw: if the project's scoped key was
      # deleted since (or this is a late retry), GitLab now supplies the
      # default key, which must never reach the project's endpoint.
      key_sha=$(printf '%s' "$REVIEW_LLM_API_KEY" | sha256sum | cut -c1-16)
      [ "$key_sha" = "$REVIEW_ROUTE_KEY_SHA" ] || { route_fail "the project key changed since resolve; rerun the whole reviewer pipeline"; return 1; }
      REVIEW_LLM_MODEL="$REVIEW_ROUTE_MODEL"
      REVIEW_LLM_BASE_URL="$REVIEW_ROUTE_BASE_URL"
      REVIEW_LLM_API="${REVIEW_ROUTE_API:-openai-completions}"
      # A default-scope model pin must not choose the model a project pays for,
      # nor a default-scope provider route the project's endpoint.
      unset REVIEW_MODEL_PROVIDER REVIEW_MODEL REVIEW_DEEP_MODEL_PROVIDER REVIEW_DEEP_MODEL REVIEW_LLM_CATALOG_PROVIDER
      ;;
    *)
      route_fail "invalid REVIEW_ROUTE (allowed: default, project, unconfigured)"
      return 1
      ;;
  esac
  [ -n "${REVIEW_LLM_API_KEY:-}" ] || { echo "[review] route: baked default (no REVIEW_LLM_API_KEY)" >&2; return 0; }
  [ -n "${REVIEW_LLM_BASE_URL:-}" ] || { route_fail "REVIEW_LLM_BASE_URL is required when REVIEW_LLM_API_KEY is set"; return 1; }
  [ -n "${REVIEW_LLM_MODEL:-}" ] || { route_fail "REVIEW_LLM_MODEL is required when REVIEW_LLM_API_KEY is set"; return 1; }
  REVIEW_LLM_API="${REVIEW_LLM_API:-openai-completions}"
  case "$REVIEW_LLM_API" in
    openai-completions|openai-responses) ;;
    *) route_fail "invalid REVIEW_LLM_API (allowed: openai-completions, openai-responses)"; return 1 ;;
  esac
  # Charset guards keep the sed substitutions below injection-free.
  case "$REVIEW_LLM_BASE_URL" in
    *[!A-Za-z0-9:/_.+-]*) route_fail "invalid REVIEW_LLM_BASE_URL (allowed: A-Za-z0-9:/_.+-)"; return 1 ;;
  esac
  case "$REVIEW_LLM_MODEL" in
    *[!A-Za-z0-9/_+.-]*) route_fail "invalid REVIEW_LLM_MODEL (allowed: A-Za-z0-9/_+.-)"; return 1 ;;
  esac
  REVIEW_LLM_CATALOG_PROVIDER="${REVIEW_LLM_CATALOG_PROVIDER:-custom-openai}"
  case "$REVIEW_LLM_CATALOG_PROVIDER" in
    *[!a-z0-9-]*) route_fail "invalid REVIEW_LLM_CATALOG_PROVIDER (allowed: a-z0-9-)"; return 1 ;;
  esac
  # A stable per-job session id for gateways that key routing/prompt-cache
  # affinity off it (e.g. OpenCode Zen's Go route hard-requires
  # x-opencode-session, see ci-settings.generic-openai.yaml). One CI job is
  # one review "conversation", so GitLab's own CI_JOB_ID (always numeric,
  # unique per job) is a stable id with no charset guard needed; $$ covers a
  # local `docker run` where CI_JOB_ID is unset.
  REVIEW_LLM_SESSION_ID="${CI_JOB_ID:-$$}"
  sed -e "s#__REVIEW_LLM_API__#${REVIEW_LLM_API}#g" \
      -e "s#__REVIEW_LLM_BASE_URL__#${REVIEW_LLM_BASE_URL}#g" \
      -e "s#__REVIEW_LLM_MODEL__#${REVIEW_LLM_MODEL}#g" \
      -e "s#__REVIEW_LLM_SESSION_ID__#${REVIEW_LLM_SESSION_ID}#g" \
      -e "s#__REVIEW_LLM_CATALOG_PROVIDER__#${REVIEW_LLM_CATALOG_PROVIDER}#g" \
      "$generic" > "$settings.tmp" && mv "$settings.tmp" "$settings" || return 1
  echo "[review] route: ${REVIEW_ROUTE:-default} ${REVIEW_LLM_CATALOG_PROVIDER} model=${REVIEW_LLM_MODEL}" >&2
}
