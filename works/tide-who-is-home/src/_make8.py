"""make.py with a limit on worker processes: python _make8.py file.py func out.glb [--draft]"""
import os, sys, time
S = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../skill/popleaf-maker/forge'))
if __name__ == '__main__':
    w = [a for a in sys.argv[1:] if not a.startswith('-')]
    home, name = os.path.split(os.path.abspath(w[0]))
    os.environ.update(FORGE_PATH=os.pathsep.join([home, S]), OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1')
    sys.path[:0] = [home, S]
    from forge import build
    t = time.time()
    build(name.removesuffix('.py'), w[1], w[2], '--draft' in sys.argv, workers=7)
    print('seconds', round(time.time() - t, 1), os.path.getsize(w[2]))
