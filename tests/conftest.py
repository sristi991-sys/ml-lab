import importlib.util
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

SLUGS = ["linear-regression", "kmeans", "logistic-regression", "backprop", "attention"]


def folder(slug):
    return ROOT / "challenges" / slug.replace("-", "_")


def read(slug, name):
    return (folder(slug) / name).read_text("utf-8")


def solution(slug):
    spec = importlib.util.spec_from_file_location("solution_" + slug.replace("-", "_"), folder(slug) / "solution.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def submit(slug, code, mode="submit"):
    from grader.judge import handle
    return handle({"slug": slug, "code": code, "mode": mode})


def bank(slug):
    return json.loads(read(slug, "meta.json"))
