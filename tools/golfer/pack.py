import gzip,json,struct,numpy as np
DT={'Float32Array':np.float32,'Uint32Array':np.uint32,'Uint16Array':np.uint16,'Int16Array':np.int16,'Uint8Array':np.uint8,'Int32Array':np.int32,'Int8Array':np.int8}
def load(p):
    b=open(p,'rb').read()
    if b[:2]==b'\x1f\x8b': b=gzip.decompress(b)
    assert b[:4]==b'MHP1',b[:4]
    n=struct.unpack('<I',b[4:8])[0]; h=json.loads(b[8:8+n]); body=b[8+n:]
    # alignment?
    arrs={}
    for a in h['arrays']:
        dt=np.dtype(DT[a['type']]);
        arrs[a['name']]=np.frombuffer(body,dt,a['length'],a['offset'])
    return h['meta'],arrs
