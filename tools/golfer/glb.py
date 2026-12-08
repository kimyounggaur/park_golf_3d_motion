import json,struct,numpy as np
CT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
def read(p):
    b=open(p,'rb').read(); off=12; j=None; bin_=b''
    while off<len(b):
        l,t=struct.unpack('<II',b[off:off+8]); c=b[off+8:off+8+l]
        if t==0x4E4F534A: j=json.loads(c)
        else: bin_=c
        off+=8+l
    return j,bin_
def acc(j,bin_,i):
    a=j['accessors'][i]; bv=j['bufferViews'][a['bufferView']]
    dt=np.dtype(CT[a['componentType']]); n=NC[a['type']]
    o=bv.get('byteOffset',0)+a.get('byteOffset',0); st=bv.get('byteStride')
    if st and st!=dt.itemsize*n:
        raw=np.frombuffer(bin_,np.uint8,a['count']*st,o).reshape(a['count'],st)[:,:dt.itemsize*n]
        arr=raw.copy().view(dt).reshape(a['count'],n)
    else:
        arr=np.frombuffer(bin_,dt,a['count']*n,o).reshape(a['count'],n).copy()
    return arr
def quat2m(q):
    x,y,z,w=q
    return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def local(n):
    if 'matrix' in n: return np.array(n['matrix']).reshape(4,4).T
    M=np.eye(4); R=quat2m(n.get('rotation',[0,0,0,1])); S=np.diag(n.get('scale',[1,1,1]))
    M[:3,:3]=R@S; M[:3,3]=n.get('translation',[0,0,0]); return M
def worlds(j):
    par={}
    for i,n in enumerate(j['nodes']):
        for c in n.get('children',[]): par[c]=i
    W={}
    def w(i):
        if i in W: return W[i]
        M=local(j['nodes'][i]); 
        if i in par: M=w(par[i])@M
        W[i]=M; return M
    for i in range(len(j['nodes'])): w(i)
    return W,par
