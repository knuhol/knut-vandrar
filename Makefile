.DEFAULT_GOAL := help

BACKEND_PYTHON ?= .venv/bin/python
PYTHON := $(if $(filter /%,$(BACKEND_PYTHON)),$(BACKEND_PYTHON),$(abspath backend/$(BACKEND_PYTHON)))
CONFIG := $(abspath scripts/config.py)
BACKEND_TEST := python3 "$(CONFIG)" run test backend --
FRONTEND_TEST := python3 "$(CONFIG)" run test frontend-build --
COMPOSE := ./scripts/compose.sh

export BASE
BASE_ARG := $(if $(BASE),--base "$$BASE")

# Record assignments before overriding the variables that implement validation.
override arguments := $(strip $(foreach name,$(.VARIABLES),$(if $(filter command line,$(origin $(name))),$(name))) $(if $(filter command line,$(origin name)),name))

# MAKECMDGOALS selects which public command's parameters are valid.
ifneq ($(filter MAKECMDGOALS,$(arguments)),)
$(error Unknown parameter: MAKECMDGOALS)
endif

override dev_targets := dev/setup dev/start dev/stop dev/restart dev/rebuild dev/status dev/logs \
	dev/format/check dev/format/fix dev/lint dev/test/quick dev/test/all dev/generate-api \
	dev/preview/list dev/preview/start dev/preview/stop dev/preview/remove \
	dev/preview/refresh dev/preview/cleanup
override data_targets := data/db/backup data/db/restore data/media/sync data/media/export \
	data/media/import data/media/cleanup data/media/backfill data/retranslate \
	data/content/config data/content/skill

# One allowlist per public command that takes assignments.
override parameters_dev/logs := service
override parameters_dev/preview/start := issue
override parameters_dev/preview/stop := issue
override parameters_dev/preview/remove := issue pr
override parameters_data/db/backup := from to ssh verbose
override parameters_data/db/restore := from to ssh source-env reconcile database dry-run verbose
override parameters_data/media/sync := from to ssh snapshot dry-run verbose
override parameters_data/media/export := from to ssh snapshot verbose
override parameters_data/media/import := from to ssh verbose
override parameters_data/media/cleanup := target ssh release retire-legacy dry-run verbose
override parameters_data/media/backfill := target ssh dry-run verbose
override parameters_data/retranslate := model authorized-count confirm-paid

override public_goals := $(filter help help/dev help/data dev data $(dev_targets) $(data_targets),$(MAKECMDGOALS))
override parameter_goals := $(foreach goal,$(public_goals),$(if $(filter override,$(origin parameters_$(goal))),$(goal)))
override boolean_parameters := help dry-run verbose retire-legacy confirm-paid

override define argument_newline


endef

ifneq ($(word 2,$(parameter_goals)),)
$(error Run one parameterised command per invocation)
endif
ifneq ($(strip $(public_goals))$(if $(MAKECMDGOALS),,default),)
override allowed := $(if $(parameter_goals),help $(parameters_$(strip $(parameter_goals))))
override unknown := $(filter-out $(allowed),$(arguments))
ifneq ($(unknown),)
$(error Unknown parameter(s) for $(or $(public_goals),help): $(unknown))
endif
override invalid_newlines := $(strip $(foreach name,$(arguments),$(if $(findstring $(argument_newline),$(value $(name))),$(name))))
ifneq ($(invalid_newlines),)
$(error Parameter values cannot contain newlines: $(invalid_newlines))
endif
override invalid_booleans := $(foreach name,$(filter $(boolean_parameters),$(arguments)),\
	$(if $(word 2,x$(value $(name))x),$(name),$(if $(filter xyesx xnox,x$(value $(name))x),,$(name))))
ifneq ($(strip $(invalid_booleans)),)
$(error Use yes or no for $(strip $(invalid_booleans)))
endif
endif

# Preserve command-line values literally when passing them to the shell.
MAKEOVERRIDES :=
unexport help service issue pr from to ssh source-env verbose reconcile database snapshot target release retire-legacy dry-run model authorized-count confirm-paid
quote = '$(subst ','"'"',$(value $(1)))'
option = $(if $(filter $(1),$(arguments)),--$(1)=$(call quote,$(1)))
flag = $(if $(and $(filter $(1),$(arguments)),$(filter yes,$(value $(1)))),--$(1))
# help=no only disables explicit help. With no operation arguments, show usage anyway.
show_usage := $(or $(and $(filter help,$(arguments)),$(filter yes,$(value help))),$(if $(filter-out help,$(arguments)),,yes))

help:
ifeq ($(filter dev data,$(MAKECMDGOALS)),)
	@printf '%s\n' 'Choose a command group with make help dev or make help data.'
else
	@:
endif

dev data:
ifeq ($(filter help,$(MAKECMDGOALS)),)
	@printf '%s\n' 'Run make help $@ to see its commands.'
endif

ifeq ($(filter help,$(MAKECMDGOALS)),help)
dev: help/dev
data: help/data
endif

help/dev:
	@printf '%s\n' \
		'Local development' \
		'  make dev/setup          Prepare local configuration and storage' \
		'  make dev/start          Start services in the background' \
		'  make dev/stop           Stop services and keep persistent data' \
		'  make dev/restart        Restart without rebuilding' \
		'  make dev/rebuild        Stop, rebuild, and recreate services' \
		'  make dev/status         Show service status' \
		'  make dev/logs service=all  Follow sanitized logs' \
		'  make dev/format/check   Check formatting' \
		'  make dev/format/fix     Apply formatting' \
		'  make dev/lint           Check formatting, lint, types, and OpenAPI' \
		'  make dev/test/quick     Run isolated frontend, backend, and tooling tests' \
		'  make dev/test/all       Run checks, PostgreSQL, browser tests, and builds' \
		'  make dev/generate-api   Regenerate the tracked OpenAPI schema' \
		'' \
		'Managed previews' \
		'  make dev/preview/list' \
		'  make dev/preview/start issue=KV-XX' \
		'  make dev/preview/stop issue=KV-XX' \
		'  make dev/preview/remove issue=KV-XX pr=123' \
		'  make dev/preview/refresh' \
		'  make dev/preview/cleanup'

help/data:
	@printf '%s\n' \
		'Database and media' \
		'  make data/db/backup from=local' \
		'  make data/db/restore from=backup.zip to=local' \
		'  make data/media/sync from=prod to=local ssh=knut-1' \
		'  make data/media/export from=local' \
		'  make data/media/import from=media.zip to=local' \
		'  make data/media/cleanup target=local dry-run=yes' \
		'  make data/media/backfill target=local dry-run=yes' \
		'  make data/retranslate help=yes' \
		'' \
		'Editorial access' \
		'  make data/content/config  Configure an existing editorial credential' \
		'  make data/content/skill   Install or update deliver-hike and deliver-location'

dev/setup:
	$(COMPOSE) setup

dev/start:
	$(COMPOSE) up --detach --wait

dev/stop:
	$(COMPOSE) down

dev/restart:
	$(COMPOSE) restart

dev/rebuild:
	$(COMPOSE) stop
	$(COMPOSE) up --build --force-recreate --detach --wait

dev/status:
	@echo 'Target: local'
	@$(COMPOSE) ps --all --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'

dev/logs:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make dev/logs service=all|postgres|migrate|backend|frontend|translation-worker',\
		python3 scripts/local_logs.py --follow $(if $(filter all,$(value service)),,-- $(call quote,service)))

dev/preview/list:
	@python3 scripts/preview.py list

dev/preview/start:
	@$(if $(show_usage),printf '%s\n' 'Usage: make dev/preview/start issue=KV-XX',\
		python3 scripts/preview.py start -- $(call quote,issue))

dev/preview/stop:
	@$(if $(show_usage),printf '%s\n' 'Usage: make dev/preview/stop issue=KV-XX',\
		python3 scripts/preview.py stop -- $(call quote,issue))

dev/preview/remove:
	@$(if $(show_usage),printf '%s\n' 'Usage: make dev/preview/remove issue=KV-XX pr=123',\
		python3 scripts/preview.py $(call option,pr) remove -- $(call quote,issue))

dev/preview/refresh:
	@python3 scripts/preview.py refresh

dev/preview/cleanup:
	@python3 scripts/preview.py cleanup

dev/format/check:
	npm --workspace frontend run format:check
	"$(PYTHON)" -I tools/check_readability.py --ruff format-check

dev/format/fix:
	npm --workspace frontend run format:fix
	"$(PYTHON)" -I tools/check_readability.py --ruff fix
	"$(PYTHON)" -I tools/check_readability.py --ruff format

dev/lint: .check-readability dev/format/check
	"$(PYTHON)" -I tools/check_policy.py
	node tools/check_web_policy.mjs
	$(FRONTEND_TEST) npm --workspace frontend run lint
	"$(PYTHON)" -I tools/check_readability.py --ruff lint
	$(FRONTEND_TEST) npm --workspace frontend run typecheck
	cd backend && "$(PYTHON)" -I -m mypy
	cd backend && $(BACKEND_TEST) "$(PYTHON)" scripts/export_openapi.py --check

.check-readability:
	"$(PYTHON)" -I tools/check_readability.py

dev/test/quick: .test-frontend .test-backend .test-tools

dev/test/all: dev/lint .test-frontend .test-tools .check-security .test-postgres .test-browser
	python3 scripts/check_builds.py

.test-frontend:
	$(FRONTEND_TEST) npm --workspace frontend run test:ci

.test-backend:
	cd backend && $(BACKEND_TEST) "$(PYTHON)" -I -m pytest -c pyproject.toml --no-cov

.test-tools:
	"$(PYTHON)" -I -m unittest discover -s tools/tests -t .
	node --test tools/tests/*.test.mjs

.test-postgres:
	$(BACKEND_TEST) "$(PYTHON)" scripts/test_postgres.py $(PYTEST_ARGS)

.test-browser:
	python3 tools/tests/browser/run.py

.check-security:
	"$(PYTHON)" scripts/check-backup-artifacts.py $(BASE_ARG)
	"$(PYTHON)" scripts/check-secrets.py $(BASE_ARG)

.coverage:
	@set -eu; git diff --quiet HEAD && test -z "$$(git ls-files --others --exclude-standard)" || { echo "Coverage evidence requires a clean checkout at the measured commit." >&2; exit 1; }; \
	sha=$$(git rev-parse --verify HEAD); out="$(CURDIR)/coverage/$$sha"; mkdir -p "$$out"; \
	(cd backend && $(BACKEND_TEST) "$(PYTHON)" -I -m pytest -c pyproject.toml --cov-report="json:$$out/backend.json"); \
	$(FRONTEND_TEST) npm --workspace frontend run test:ci -- --coverage --coverageReporters=json-summary --coverageDirectory="$$out/frontend"

dev/generate-api:
	cd backend && $(BACKEND_TEST) "$(PYTHON)" scripts/export_openapi.py

data/db/backup:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make data/db/backup from=local|dev|prod [to=backup.zip] [ssh=host] [verbose=yes|no]',\
		./scripts/db-dump.sh $(call option,from) $(call option,to) $(call option,ssh) $(call flag,verbose))

data/db/restore:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make data/db/restore from=backup.zip to=local|dev|prod [source-env=local|dev|prod] [ssh=host] [dry-run=yes|no] [verbose=yes|no]' \
			'       make data/db/restore reconcile=OPERATION to=local|dev|prod [database=NAME] [ssh=host] [verbose=yes|no]',\
		./scripts/db-restore.sh $(call option,from) $(call option,to) $(call option,ssh) $(call option,source-env) \
			$(call option,reconcile) $(call option,database) $(call flag,dry-run) $(call flag,verbose))

data/media/sync:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make data/media/sync from=ENV to=ENV [ssh=host] [snapshot=db.zip] [dry-run=yes|no] [verbose=yes|no]',\
		./scripts/media-sync.sh $(call option,from) $(call option,to) $(call option,ssh) \
			$(call option,snapshot) $(call flag,dry-run) $(call flag,verbose))

data/media/export:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make data/media/export from=local|dev|prod [to=media.zip] [ssh=host] [snapshot=db.zip] [verbose=yes|no]',\
		./scripts/media-export.sh $(call option,from) $(call option,to) $(call option,ssh) \
			$(call option,snapshot) $(call flag,verbose))

data/media/import:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make data/media/import from=media.zip to=local|dev|prod [ssh=host] [verbose=yes|no]',\
		./scripts/media-import.sh $(call option,from) $(call option,to) $(call option,ssh) $(call flag,verbose))

data/media/cleanup:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make data/media/cleanup target=local|dev|prod [ssh=host] [release=PROTECTION] [retire-legacy=yes|no] [dry-run=yes|no] [verbose=yes|no]',\
		./scripts/media-cleanup.sh $(call option,target) $(call option,ssh) $(call option,release) \
			$(call flag,retire-legacy) $(call flag,dry-run) $(call flag,verbose))

data/media/backfill:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make data/media/backfill target=local|dev|prod [ssh=host] [dry-run=yes|no] [verbose=yes|no]',\
		./scripts/media-backfill-gallery.sh $(call option,target) $(call option,ssh) \
			$(call flag,dry-run) $(call flag,verbose))

data/retranslate:
	@$(if $(show_usage),\
		printf '%s\n' 'Usage: make data/retranslate model=MODEL authorized-count=COUNT confirm-paid=yes',\
		$(if $(and $(filter yes,$(value confirm-paid)),$(filter confirm-paid,$(arguments)),$(value model),$(value authorized-count)),\
			./scripts/translations-retranslate.sh $(call option,model) $(call option,authorized-count) --confirm-paid,\
			printf '%s\n' 'Set model, authorized-count and confirm-paid=yes to submit paid translation jobs.' >&2; exit 2))

data/content/config:
	@./scripts/editorial-config.sh

data/content/skill:
	@./scripts/editorial-skill.sh

.PHONY: help help/dev help/data dev data $(dev_targets) $(data_targets)
.PHONY: .test-frontend .test-backend .test-tools .test-postgres .test-browser .check-readability .check-security .coverage
