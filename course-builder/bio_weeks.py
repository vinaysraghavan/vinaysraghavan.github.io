"""Weeks of the biosignal processing course, gathered from the parts in bio_src/ (weeks1.py: weeks 1–4, weeks2.py: 5–8, weeks3.py: 9–12)."""
import importlib.util, pathlib
HERE = pathlib.Path(__file__).resolve().parent
WEEKS, BIO = [], {}
for k in (1, 2, 3):
    p = HERE / "bio_src" / f"weeks{k}.py"
    if p.exists():
        spec = importlib.util.spec_from_file_location(f"bio_weeks{k}", p); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        WEEKS += m.WEEKS; BIO.update(m.BIO)
