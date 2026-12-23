"""Builds one model.

    python make.py <file.py> <function> <out.glb> [--draft] [--workers N]

The function returns a forge.Model. --draft halves the texture for a quick look. --workers is the number of
processes, by default two less than the processors and at most 10; fewer need less memory.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))

if __name__ == '__main__':
    words = sys.argv[1:]
    draft = '--draft' in words
    workers = None
    if '--workers' in words:
        i = words.index('--workers')
        workers = next((int(w) for w in words[i + 1:i + 2] if w.isdigit() and int(w)), None) or sys.exit(__doc__)
        del words[i:i + 2]
    words = [w for w in words if w != '--draft']
    if len(words) != 3 or any(w.startswith('-') for w in words):
        sys.exit(__doc__)
    file, call, out = words
    home, name = os.path.split(os.path.abspath(file))
    # Worker processes import the same modules again and find them through this variable.
    os.environ['FORGE_PATH'] = os.pathsep.join([home, HERE])
    sys.path[:0] = [home, HERE]
    from forge import build
    build(name.removesuffix('.py'), call, out, draft, workers)
