"""Join bio_src/core.js and the demo parts (part1.js, part2.js, part3.js) into docs/bio.js. Run: python3 course-builder/bio_src/assemble.py"""
import pathlib
HERE = pathlib.Path(__file__).resolve().parent
core = (HERE / "core.js").read_text()
parts = [(HERE / f"part{k}.js").read_text() for k in (1, 2, 3) if (HERE / f"part{k}.js").exists()]
(HERE.parent.parent / "docs" / "bio.js").write_text(core.replace("  /* @@PARTS@@ */\n", "\n".join(parts)))
print("docs/bio.js written with", len(parts), "part(s)")
