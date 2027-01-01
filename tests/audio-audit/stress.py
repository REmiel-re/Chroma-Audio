"""Independent 8x reconstruction of the bundled processor's output."""
from pathlib import Path
import subprocess, sys
import numpy as np
from scipy.signal import resample_poly

raw=subprocess.check_output(['node',str(Path(__file__).with_name('limiter.cjs')),*sys.argv[1:]])
samples=np.frombuffer(raw,'<f4')
for fs in (32000,44100,48000,96000,192000):
    n=128*((fs+127)//128)
    x=samples[:n*2].reshape(2,n)
    samples=samples[n*2:]
    tp=abs(resample_poly(x,8,1,axis=1,window=('kaiser',10))).max()
    print(fs,'8x peak',round(20*np.log10(tp),3),'dBTP')
    assert tp<1
assert len(samples)==0
