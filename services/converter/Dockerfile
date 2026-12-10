FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000 \
    SAL_USE_VCLPLUGIN=svp \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1 \
    LIBREOFFICE_PROFILE_TEMPLATE=/app/lo_profile_template \
    LIBREOFFICE_CACHE_DIR=/app/lo_cache

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libreoffice-writer \
        fonts-noto-core \
        fonts-dejavu-core \
        fonts-liberation \
    && rm -rf /var/lib/apt/lists/* \
    && fc-cache -f

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

RUN useradd --create-home --shell /bin/sh appuser \
    && mkdir -p /app/lo_profile_template /app/lo_cache \
    && chown -R appuser:appuser /app

USER appuser

# Pre-warm LibreOffice UNO profile and user fontconfig cache at image build time
RUN python -c "import pathlib, docx; d = docx.Document(); d.add_paragraph('Xin chào tiếng Việt'); p = pathlib.Path('/tmp/lo_warmup'); p.mkdir(parents=True, exist_ok=True); d.save(p / 'warm.docx')" \
    && XDG_CACHE_HOME=/app/lo_cache soffice \
        --headless --invisible --nologo --nodefault --nolockcheck --norestore --nofirststartwizard \
        -env:UserInstallation=file:///app/lo_profile_template \
        --convert-to pdf --outdir /tmp/lo_warmup /tmp/lo_warmup/warm.docx \
    && test -s /tmp/lo_warmup/warm.pdf \
    && rm -rf /tmp/lo_warmup

EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
