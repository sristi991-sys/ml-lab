# Image that runs learner code. Build: docker build -f docker/sandbox.Dockerfile -t ml-lab-sandbox .
FROM python:3.13-slim
RUN pip install --no-cache-dir numpy && pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
COPY grader/worker.py grader/codec.py /app/
ENV OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1 HOME=/tmp
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["python", "/app/worker.py"]
