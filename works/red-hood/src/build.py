"""python build.py girl wolf cottage ... [--draft]: makes ../models/<name>.glb"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
FORGE = os.path.join(HERE, '..', '..', '..', 'tools', 'forge')
os.environ['FORGE_PATH'] = os.pathsep.join([HERE, FORGE])
sys.path[:0] = [HERE, FORGE]

#: Small things share one module.
PROPS = ('cottage', 'ground', 'mushroom', 'butterfly', 'bun')

if __name__ == '__main__':
    from forge import build
    names = [a for a in sys.argv[1:] if not a.startswith('-')]
    for name in names:
        build(*(('props', name) if name in PROPS else (name, 'model')), os.path.join(HERE, '..', 'models', f'{name}.glb'), '--draft' in sys.argv)
