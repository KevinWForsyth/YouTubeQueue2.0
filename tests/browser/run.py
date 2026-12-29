# Run from the add-on folder: python3 tests/browser/run.py [word in test name]
import importlib
import sys
from pathlib import Path

# Cache folders would end up inside the add-on
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from harness import check, extension  # noqa: E402

word = sys.argv[1] if len(sys.argv) > 1 else ""
results = []
for file in sorted(Path(__file__).parent.glob("test_*.py")):
    module = importlib.import_module(file.stem)
    for name, test in list(vars(module).items()):
        if not name.startswith("test_") or word not in name:
            continue
        try:
            with extension() as ext:
                test(ext)
                check(not ext.errors, f"page errors: {ext.errors}")
            results.append(True)
            print("PASS", name, flush=True)
        except Exception as error:
            results.append(False)
            print("FAIL", name, "-", str(error).splitlines()[0], flush=True)
print(f"{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
