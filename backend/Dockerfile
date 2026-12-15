ARG PYTHON_VERSION
FROM python:${PYTHON_VERSION}-slim AS base
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends tzdata && rm -rf /var/lib/apt/lists/*
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH" PYTHONPATH="/app/src"
COPY maps/config.json maps/vandrar.json /maps/
COPY frontend/src/styles/tokens.css /frontend/src/styles/tokens.css
COPY frontend/src/maps/attribution.json /frontend/src/maps/attribution.json
COPY backend/requirements.txt backend/constraints.txt backend/pyproject.toml ./
ARG REPORT_PYTHON_DEPENDENCIES=0
RUN --mount=type=bind,source=scripts/python_dependency_report.py,target=/tmp/python_dependency_report.py \
    if [ "$REPORT_PYTHON_DEPENDENCIES" = 1 ]; then \
      report_dir="$(mktemp -d)" && \
      TMPDIR="$report_dir" PIP_NO_CLEAN=1 python -m pip install --no-cache-dir \
        --report "$report_dir/pip-install.json" -r requirements.txt && \
      python -I /tmp/python_dependency_report.py "$report_dir" > /opt/python-dependencies.json && \
      rm -rf "$report_dir"; \
    else \
      python -m pip install --no-cache-dir -r requirements.txt; \
    fi

FROM base AS development
ARG API_PORT
ARG API_HOST
COPY backend/ .
EXPOSE ${API_PORT}
CMD ["sh", "-c", "alembic -c alembic.ini upgrade head && uvicorn knut_vandrar_backend.main:app --host ${API_HOST} --port ${API_PORT} --reload"]

FROM base AS production
ARG API_PORT
ARG API_HOST
# Apply available base-package patches and keep build tools out of the runtime.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/* \
    && python -m pip uninstall --yes pip \
    && /usr/local/bin/python -m pip uninstall --yes pip \
    && rm -rf "$(python -c 'import sysconfig; print(sysconfig.get_path("stdlib"))')/ensurepip"
COPY backend/alembic.ini ./
COPY backend/alembic/ ./alembic/
COPY backend/scripts/ ./scripts/
COPY backend/src/ ./src/
EXPOSE ${API_PORT}
CMD ["sh", "-c", "alembic -c alembic.ini upgrade head && uvicorn knut_vandrar_backend.main:app --host ${API_HOST} --port ${API_PORT} --proxy-headers --forwarded-allow-ips=*"]
