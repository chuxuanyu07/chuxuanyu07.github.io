"""Append one sealed issue to a static archive. The runner has only a public key."""
import json,os,secrets
from pathlib import Path
from base64 import b64encode
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives import serialization,hashes
from cryptography.hazmat.primitives.asymmetric import padding
from collect import collect,download,LIMIT

ROOT=Path(__file__).resolve().parent
def save(path,data):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,indent=2)+'\n')
    os.replace(tmp,path)

def seal(day,pem):
    public=serialization.load_pem_public_key(pem)
    key=AESGCM.generate_key(256)
    iv=secrets.token_bytes(12)
    body=json.dumps(day,ensure_ascii=False).encode()
    payload=AESGCM(key).encrypt(iv,body,day['date'].encode())
    wrapped=public.encrypt(key,padding.OAEP(mgf=padding.MGF1(hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
    return dict(date=day['date'],key=b64encode(wrapped).decode(),data=b64encode(iv+payload).decode())

if __name__=='__main__':
    path=ROOT.parents[1]/'paper'/'issues.json'
    archive=json.loads(path.read_text())
    date,picks=collect(download())
    if picks and all(d['date']!=date for d in archive):
        issue=seal(dict(date=date,papers=picks[:LIMIT]),(ROOT/'public.pem').read_bytes())
        archive.append(dict(issue,keyId=2))
        save(path,sorted(archive,key=lambda d:d['date'],reverse=True))
        print(date,'issue encrypted')
    else:
        print(date,'nothing new')
